const EVENT = "group_call_signal";

const validId = (id) =>
  typeof id === "string" && /^[a-f0-9]{24}$/.test(id);

// STOP MICROPHONE STREAM
export function stopGroupVoiceStream(stream) {
  for (const track of stream?.getTracks() || []) {
    track.stop();
  }
}

// GET MICROPHONE STREAM
export async function getGroupVoiceStream({
  signal,
  mediaDevices = globalThis.navigator?.mediaDevices,
} = {}) {
  if (signal?.aborted) {
    throw new DOMException("Media request cancelled", "AbortError");
  }

  if (!mediaDevices?.getUserMedia) {
    throw new Error("Microphone requires HTTPS or localhost");
  }

  const stream = await mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  });

  if (signal?.aborted) { stopGroupVoiceStream(stream); throw new DOMException("Media request cancelled", "AbortError"); }
  if (!stream.getAudioTracks().length) {
    stopGroupVoiceStream(stream);
    throw new Error("Microphone unavailable");
  }

  return stream;
}

// CREATE GROUP VOICE MESH
export function createGroupVoiceMesh({
  socket,
  callId,
  userId,
  localStream,
  audioControls,
  iceServers = [],
  iceTransportPolicy = "all",
  onRemoteStream = () => {},
  onPeerState = () => {},
  onError = () => {},
  onClosed = () => {},
  PeerConnection = globalThis.RTCPeerConnection,
  Stream = globalThis.MediaStream,
}) {
  if (
    !validId(callId) ||
    !validId(userId) ||
    !localStream ||
    !socket ||
    !PeerConnection ||
    !Stream
  ) {
    throw new Error("Invalid voice mesh configuration");
  }

  const peers = new Map();
  const pending = new Map();

  let closed = false;
  let initialized = false;
  let revision = -1;
  const retired = new Map();
  let ownGeneration = 0;
  let muted = localStream
    .getAudioTracks()
    .every((track) => !track.enabled);

  let watchedTrack = null;

  // REPORT ERROR
  function report(error) {
    if (!closed) {
      onError(
        error instanceof Error
          ? error
          : new Error(String(error))
      );
    }
  }

  // SEND SIGNAL
  function send(id, signal) {
    return new Promise((resolve, reject) => {
      if (closed || !socket.connected) {
        return reject(
          new Error("Signaling disconnected")
        );
      }

      socket.timeout(10000).emit(
        EVENT,
        {
          callId,
          targetId: id,
          generation: peers.get(id)?.generation,
          signal,
        },
        (error, response) => {
          if (error || !response?.success) {
            reject(
              new Error(
                response?.message || "Signaling timeout"
              )
            );
          } else {
            resolve(response);
          }
        }
      );
    });
  }

  function current(peer) {
    return !closed && peers.get(peer.id) === peer;
  }

  // PEER TASK QUEUE
  function queue(peer, fn) {
    peer.queue = peer.queue
      .then(async () => {
        if (current(peer)) {
          await fn();
        }
      })
      .catch((error) => {
        if (current(peer)) {
          report(error);
          retired.set(peer.id, peer.epoch);
          remove(peer.id);
        }
      });

    return peer.queue;
  }

  // REMOVE PEER
  function remove(id) {
    const peer = peers.get(id);

    pending.delete(id);

    if (!peer) return;

    peers.delete(id);

    peer.pc.ontrack = null;
    peer.pc.onicecandidate = null;
    peer.pc.onconnectionstatechange = null;

    peer.detachAudio?.();

    peer.pc.close();

    onRemoteStream(id, null);
  }

  // MICROPHONE DISCONNECTED
  function microphoneEnded() {
    if (
      !closed &&
      !localStream
        .getAudioTracks()
        .some((track) => track.readyState === "live")
    ) {
      close("microphone_ended");
    }
  }

  // REFRESH MICROPHONE
  function refreshMicrophone() {
    if (closed) return;

    watchedTrack?.removeEventListener(
      "ended",
      microphoneEnded
    );

    watchedTrack =
      localStream.getAudioTracks()[0] || null;

    if (!watchedTrack || watchedTrack.readyState === "ended") {
      close("microphone_ended");
      return;
    }

    muted = audioControls?.snapshot().muted ?? muted;
    watchedTrack.enabled = !muted;

    watchedTrack.addEventListener(
      "ended",
      microphoneEnded
    );
  }

  // MUTE / UNMUTE
  function setMuted(value) {
    if (closed) return;

    muted = Boolean(value);

    for (const track of localStream.getAudioTracks()) {
      track.enabled = !muted;
    }

    if (
      audioControls &&
      audioControls.snapshot().muted !== muted
    ) {
      audioControls.setMuted(muted);
    }
  }

  // CLOSE GROUP CALL
  function close(reason = "closed") {
    if (closed) return;

    closed = true;

    socket.off(EVENT, receive);
    socket.off("disconnect", disconnect);
    socket.off("group_call_ended", ended);
    socket.off("group_call_removed", ended);

    watchedTrack?.removeEventListener(
      "ended",
      microphoneEnded
    );

    for (const id of [...peers.keys()]) {
      remove(id);
    }

    pending.clear();

    stopGroupVoiceStream(localStream);

    onClosed(reason);
  }

  function disconnect() {
    close("disconnected");
  }

  function ended(data) {
    if (data?.callId === callId) {
      close("call_ended");
    }
  }

  // CREATE PEER CONNECTION
  function create(id, epoch, generation) {
    const pc = new PeerConnection({
      iceServers,
      iceTransportPolicy,
    });

    const peer = {
      id,
      epoch,
      generation,
      pc,
      queue: Promise.resolve(),
      ice: [],
      out: [],
      sentDescription: false,
      remote: new Stream(),
      detachAudio: null,
    };

    peers.set(id, peer);

    try {
      for (const track of localStream.getAudioTracks()) {
        pc.addTrack(track, localStream);
      }

      if (audioControls) {
        peer.detachAudio = audioControls.attachPeer(
          id,
          pc,
          userId < id
        );
      }
    } catch (error) {
      remove(id);
      throw error;
    }

    // RECEIVE REMOTE AUDIO
    pc.ontrack = (event) => {
      if (!current(peer)) return;

      if (event.track.kind !== "audio") return;

      const exists = peer.remote
        .getTracks()
        .some((track) => track.id === event.track.id);

      if (!exists) {
        peer.remote.addTrack(event.track);
      }

      onRemoteStream(id, peer.remote);
    };

    // CONNECTION STATE
    pc.onconnectionstatechange = () => {
      if (current(peer)) {
        onPeerState(id, pc.connectionState);
      }
    };

    // ICE CANDIDATES
    pc.onicecandidate = (event) => {
      if (!current(peer) || !event.candidate) return;

      const candidate = event.candidate.toJSON
        ? event.candidate.toJSON()
        : event.candidate;

      if (!peer.sentDescription) {
        if (peer.out.length < 512) {
          peer.out.push(candidate);
        }

        return;
      }

      queue(peer, () =>
        send(id, {
          type: "ice",
          candidate,
        })
      );
    };

    return peer;
  }

  // CREATE OFFER / ANSWER
  async function description(peer, type) {
    const desc =
      type === "offer"
        ? await peer.pc.createOffer()
        : await peer.pc.createAnswer();

    if (!current(peer)) return;

    await peer.pc.setLocalDescription(desc);

    if (!current(peer)) return;

    await send(peer.id, {
      type,
      sdp: peer.pc.localDescription.sdp,
    });

    if (!current(peer)) return;

    peer.sentDescription = true;

    for (const candidate of peer.out.splice(0)) {
      if (!current(peer)) return;

      await send(peer.id, {
        type: "ice",
        candidate,
      });
    }
  }

  // APPLY REMOTE SIGNAL
  function apply(peer, signal) {
    return queue(peer, async () => {
      if (signal.type === "ice") {
        if (!signal.candidate) return;

        if (!peer.pc.remoteDescription) {
          if (peer.ice.length < 512) {
            peer.ice.push(signal.candidate);
          }
        } else {
          await peer.pc.addIceCandidate(
            signal.candidate
          );
        }

        return;
      }

      if (
        !["offer", "answer"].includes(signal.type) ||
        typeof signal.sdp !== "string"
      ) {
        return;
      }

      if (
        (signal.type === "offer" && peer.id > userId) ||
        (signal.type === "answer" && peer.id < userId) ||
        peer.pc.remoteDescription
      ) {
        return;
      }

      await peer.pc.setRemoteDescription({
        type: signal.type,
        sdp: signal.sdp,
      });

      if (!current(peer)) return;

      for (const candidate of peer.ice.splice(0)) {
        await peer.pc.addIceCandidate(candidate);
      }

      if (signal.type === "offer") {
        await description(peer, "answer");
      }
    });
  }

  // RECEIVE SIGNAL
  function receive(data) {
    if (
      closed ||
      data?.callId !== callId ||
      !validId(data.senderId) ||
      data.senderId === userId ||
      !data.signal
    ) {
      return;
    }

    const peer = peers.get(data.senderId);

    if (peer) {
      if (data.generation != null && data.generation !== peer.generation) return;
      apply(peer, data.signal);
      return;
    }

    if (
      !pending.has(data.senderId) &&
      pending.size >= 4
    ) {
      return;
    }

    const list = pending.get(data.senderId) || [];

    if (list.length < 64) {
      list.push(data);
    }

    pending.set(data.senderId, list);
  }

  // UPDATE GROUP PARTICIPANTS
  function updateParticipants(snapshot) {
    if (closed || snapshot?.callId !== callId) {
      return;
    }

    if (snapshot.status !== "active") {
      close("call_ended");
      return;
    }

    const rows = snapshot.participants || [];
    if (rows.length > 4 || new Set(rows.map(x=>String(x.user))).size !== rows.length || rows.some(x=>!validId(String(x.user)))) throw new Error("Invalid participant roster");
    if (Number.isSafeInteger(snapshot.revision)) { if (snapshot.revision < revision) return; revision = snapshot.revision; }
    ownGeneration = rows.find(x=>String(x.user)===userId)?.generation || 0;

    const isJoined = rows.some(
      (item) =>
        String(item.user) === userId &&
        item.status === "joined"
    );

    if (!isJoined) {
      close("not_joined");
      return;
    }

    const joined = new Map(
      rows
        .filter(
          (item) =>
            item.status === "joined" &&
            String(item.user) !== userId &&
            validId(String(item.user))
        )
        .map((item) => [
          String(item.user),
          String(item.generation ?? item.joinedAt ?? ""),
        ])
    );

    if (joined.size > 3) {
      report(
        new Error("Too many voice participants")
      );

      close("participant_limit");
      return;
    }

    // Defer topology changes during microphone switching
    if (audioControls?.snapshot().switching) {
      return;
    }

    for (const [id, peer] of peers) {
      if (
        !joined.has(id) ||
        joined.get(id) !== peer.epoch
      ) {
        if (!joined.has(id)) retired.set(id, peer.epoch);
        remove(id);
      }
    }

    for (const [id, epoch] of joined) {
      if (peers.has(id) || retired.get(id) === epoch) continue;
      const remoteGeneration = rows.find(x=>String(x.user)===id)?.generation || 0;
      const generation = userId < id ? `${ownGeneration}:${remoteGeneration}` : `${remoteGeneration}:${ownGeneration}`;
      const peer = create(id, epoch, generation);

      if (userId < id) {
        queue(peer, () =>
          description(peer, "offer")
        );
      }

      for (const data of pending.get(id) || []) {
        if (data.generation == null || data.generation === peer.generation) apply(peer, data.signal);
      }

      pending.delete(id);
    }

    if (initialized) {
      for (const id of pending.keys()) {
        const exists = rows.some(
          (item) =>
            String(item.user) === id &&
            ["joined", "invited", "left"].includes(
              item.status
            )
        );

        if (!exists) {
          pending.delete(id);
        }
      }
    }

    initialized = true;
  }

  // SOCKET LISTENERS
  // Incoming signaling is handled by groupVoiceSession.js.
  // It forwards signals through handleSignal().
  socket.on("disconnect", disconnect);
  socket.on("group_call_ended", ended);
  socket.on("group_call_removed", ended);

  refreshMicrophone();

  return {
    updateParticipants,
    handleSignal: receive,
    setMuted,
    refreshMicrophone,
    close,

    getPeerCount: () => peers.size,

    whenIdle: () =>
      Promise.all(
        [...peers.values()].map(
          (peer) => peer.queue
        )
      ),
  };
}
