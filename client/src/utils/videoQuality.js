// Local, best-effort video quality controls. Never changes audio or signaling.
export const VIDEO_PROFILES = Object.freeze({
  hd: Object.freeze({ label: 'HD', width: 1280, height: 720, fps: 24, bitrate: 1500000 }),
  sd: Object.freeze({ label: 'SD', width: 640, height: 360, fps: 20, bitrate: 550000 }),
  low: Object.freeze({ label: 'Low', width: 320, height: 180, fps: 12, bitrate: 180000 }),
});
const valid = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const metric = n => valid(n) ? n : null;
const kind = s => s?.kind || s?.mediaType;
// Select the actual video RTP stream and its selected transport, not arbitrary ICE pairs.
export function readVideoStats(report) {
  const list = Array.from(report?.values?.() || []);
  const outbound = list.filter(s => s.type === 'outbound-rtp' && kind(s) === 'video')
    .sort((a,b) => (b.bytesSent || 0) - (a.bytesSent || 0))[0];
  const remote = outbound && (report.get(outbound.remoteId) || list.find(s => s.type === 'remote-inbound-rtp' && s.localId === outbound.id));
  const transports = list.filter(s => s.type === 'transport');
  const transport = (outbound && report.get(outbound.transportId)) || (transports.length === 1 ? transports[0] : null);
  const selected = list.filter(s => s.type === 'candidate-pair' && s.selected === true);
  const pair = transport?.selectedCandidatePairId ? report.get(transport.selectedCandidatePairId) :
    transports.length <= 1 && selected.length === 1 ? selected[0] : null;
  // Only classify an explicitly selected candidate pair. Never expose IPs or credentials.
  const localType = pair && report.get(pair.localCandidateId)?.candidateType;
  const remoteType = pair && report.get(pair.remoteCandidateId)?.candidateType;
  const directTypes = ['host', 'srflx', 'prflx'];
  const route = localType === 'relay' || remoteType === 'relay' ? 'relay' :
    directTypes.includes(localType) && directTypes.includes(remoteType) ? 'direct' : 'unknown';
  return {
    route,
    rttMs: valid(remote?.roundTripTime) ? remote.roundTripTime * 1000 : valid(pair?.currentRoundTripTime) ? pair.currentRoundTripTime * 1000 : null,
    loss: valid(remote?.fractionLost) && remote.fractionLost <= 1 ? remote.fractionLost : null,
    bandwidth: metric(pair?.availableOutgoingBitrate),
    width: metric(outbound?.frameWidth), height: metric(outbound?.frameHeight), fps: metric(outbound?.framesPerSecond),
  };
}
export function classifyNetwork(s) {
  const {rttMs, loss, bandwidth} = s;
  if ((rttMs !== null && rttMs >= 550) || (loss !== null && loss >= .08) || (bandwidth !== null && bandwidth < 450000)) return 'poor';
  if ((rttMs !== null && rttMs >= 250) || (loss !== null && loss >= .025) || (bandwidth !== null && bandwidth < 1500000)) return 'fair';
  // Do not label missing metrics as good or raise quality without a bandwidth estimate.
  if (bandwidth !== null && bandwidth >= 1500000 && (rttMs !== null || loss !== null)) return 'good';
  return 'unknown';
}
export function createAutoQuality() {
  const levels = ['low', 'sd', 'hd'];
  let level = 'sd', direction = 0, streak = 0;
  return {
    update(network) {
      const target = {poor:'low', fair:'sd', good:'hd'}[network];
      const next = target ? Math.sign(levels.indexOf(target) - levels.indexOf(level)) : 0;
      if (!next) { direction = streak = 0; return level; }
      if (next !== direction) { direction = next; streak = 0; }
      streak++;
      if (streak >= (next < 0 ? 2 : 4)) {
        level = levels[levels.indexOf(level) + next];
        direction = streak = 0;
      }
      return level;
    },
    reset() { level = 'sd'; direction = streak = 0; },
  };
}
export async function applyVideoProfile(sender, name) {
  const profile = VIDEO_PROFILES[name];
  if (!profile || sender?.track?.kind !== 'video' || sender.track.readyState !== 'live') return 'unavailable';
  if (typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') return 'unsupported';
  const track = sender.track;
  const get = () => {
    const params = sender.getParameters();
    // This app uses a single video encoding; do not rewrite simulcast configuration.
    return params?.encodings?.length === 1 ? params : null;
  };
  try {
    const params = get();
    if (!params) return 'unavailable';
    const {width, height} = track.getSettings?.() || {};
    // Use long/short edges so portrait and landscape are treated consistently.
    const ratio = valid(width) && width > 0 && valid(height) && height > 0
      ? Math.max(1, Math.max(width,height)/profile.width, Math.min(width,height)/profile.height)
      : null;
    const encoding = params.encodings[0];
    encoding.maxBitrate = profile.bitrate;
    encoding.maxFramerate = profile.fps;
    if (ratio !== null) encoding.scaleResolutionDownBy = ratio;
    await sender.setParameters(params);
    // Some browsers silently ignore optional encoding parameters.
    const actual = get()?.encodings[0];
    if (actual?.maxBitrate !== profile.bitrate) return 'unsupported';
    if (ratio === null || actual.maxFramerate !== profile.fps || Math.abs((actual.scaleResolutionDownBy ?? Infinity) - ratio) > .01) return 'partial';
    return 'applied';
  } catch {
    // Retry only bitrate using fresh parameters; never change capture constraints.
    try {
      if (sender.track !== track || track.readyState !== 'live') return 'unavailable';
      const params = get();
      if (!params) return 'unavailable';
      params.encodings[0].maxBitrate = profile.bitrate;
      await sender.setParameters(params);
      return get()?.encodings[0]?.maxBitrate === profile.bitrate ? 'partial' : 'unsupported';
    } catch { return 'unsupported'; }
  }
}
// One async sample at a time; no polling outside an active video call.
export function monitorVideoQuality(peer, onUpdate, { interval = 4000, schedule = setTimeout, cancel = clearTimeout } = {}) {
  let stopped = false, running = false, pending = false, timer, mode = 'auto', revision = 0;
  let last = null, failures = 0;
  const auto = createAutoQuality();
  let target = 'sd';
  const tick = async () => {
    if (stopped || running) return;
    running = true;
    let stats = readVideoStats(null), network = 'unknown', result = 'waiting';
    const snapshot = revision;
    try {
      const sender = peer.getSenders?.().find(s => s.track?.kind === 'video' && s.track.readyState === 'live');
      const track = sender?.track;
      if (peer.connectionState === 'connected' && sender) {
        try { stats = readVideoStats(await sender.getStats()); } catch { /* Stats are optional */ }
        if (stats.route === 'unknown' && !stopped && snapshot === revision) {
          try {
            const full = readVideoStats(await peer.getStats());
            // Full report is only a fallback for the selected path, not other sender metrics.
            stats.route = full.route;
          } catch { /* Unsupported stats remain unknown. */ }
        }
        network = classifyNetwork(stats);
        if (stopped || snapshot !== revision || sender.track !== track) return;
        if (mode === 'auto' && track.enabled) target = auto.update(network);
        const profile = mode === 'auto' ? target : mode;
        if (!track.enabled) result = 'camera-off';
        else {
          const same = last?.sender === sender && last.track === track && last.profile === profile;
          if (!same) failures = 0;
          if (!same || (last.result === 'unavailable') || (last.result === 'unsupported' && failures < 3)) {
            result = await applyVideoProfile(sender, profile);
            if (stopped || snapshot !== revision || sender.track !== track) return;
            last = {sender, track, profile, result};
            if (result === 'unsupported') failures++;
          } else result = last.result;
        }
      }
      if (!stopped && snapshot === revision) onUpdate({mode, target: mode === 'auto' ? target : mode, network, stats, result});
    } finally {
      running = false;
      if (!stopped) { const delay = pending ? 0 : interval; pending = false; timer = schedule(() => { tick().catch(() => {}); }, delay); }
    }
  };
  const refresh = () => { if (stopped) return; revision++; cancel(timer); if (running) pending = true; else tick().catch(() => {}); };
  const setMode = value => {
    if (stopped || !['auto','hd','sd','low'].includes(value) || mode === value) return;
    mode = value; last = null; failures = 0;
    if (mode === 'auto') { auto.reset(); target = 'sd'; }
    refresh();
  };
  tick().catch(() => {});
  return {setMode, refresh, stop() { stopped = true; cancel(timer); }};
}
