const { queuePersonalNotification } = require("../services/personalMessageNotification");
const mongoose = require("mongoose");
const Message = require("../models/Message");
const User = require("../models/User");
const cloudinary = require("../config/cloudinary");
const uploadMedia = require("../utils/uploadMedia");
const { isEitherBlocked } = require("../middleware/checkBlocked");

// ======================================
// SEND MEDIA AND VOICE MESSAGE
// ======================================

const sendMediaMessage = async (req, res) => {
  let uploaded = null;
  let saved = false;

  try {
    const {
      receiverId,
      text = "",
    } = req.body;

    const senderId = req.user._id;

    // Check Voice Message
    const isVoice = req.body.mode === "normal-voice";

    // Validate Receiver ID
    if (
      typeof receiverId !== "string" ||
      !mongoose.isValidObjectId(receiverId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid receiver ID",
      });
    }

    // Prevent sending message to yourself
    if (
      senderId.toString() === receiverId.toLowerCase()
    ) {
      return res.status(400).json({
        success: false,
        message: "You cannot send media to yourself",
      });
    }

    // Validate File
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select a file",
      });
    }

    // Validate Caption
    if (
      typeof text !== "string" ||
      text.trim().length > 5000
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid caption",
      });
    }

    // Recheck contact access before and after Cloudinary upload.
    const contactAvailable = async () => Boolean(await User.exists({
      _id: receiverId, isBlocked: { $ne: true }, isPhoneVerified: true,
    })) && !await isEitherBlocked(senderId, receiverId);
    if (!(["normal", "normal-voice"].includes(req.body.mode)) || (isVoice && text !== "") || !await contactAvailable()) {
      return res.status(403).json({ success: false, message: "Contact or media mode unavailable" });
    }

    // Check Receiver
    const receiver = await User.findById(
      receiverId
    ).select("_id");

    if (!receiver) {
      return res.status(404).json({
        success: false,
        message: "Receiver not found",
      });
    }

    // ======================================
    // UPLOAD FILE TO CLOUDINARY
    // ======================================

    uploaded = await uploadMedia(req.file);

    const {
      messageType,
      attachment,
      duration = 0,
    } = uploaded;

    // Voice and ordinary media remain separate explicit modes.
    const audioKind = mime => {
      const type = String(mime || "").split(";")[0].trim().toLowerCase();
      if (["audio/mpeg","audio/mp3"].includes(type)) return "mp3";
      if (["audio/wav","audio/x-wav","audio/vnd.wave"].includes(type)) return "wav";
      return null;
    };
    const incomingAudio = audioKind(req.file.mimetype);
    const detectedAudio = audioKind(attachment?.mimeType);
    const ordinaryAllowed = incomingAudio
      ? messageType === "audio" && detectedAudio === incomingAudio
      : ["image", "video", "document"].includes(messageType);
    if (isVoice ? messageType !== "audio" : !ordinaryAllowed) {
      const error = new Error(
        "Unsupported media type"
      );

      error.statusCode = 400;

      throw error;
    }

    // Validate Duration
    const validDuration =
      Number.isFinite(duration) && duration > 0
        ? duration
        : 0;

    // Media Message Labels
    const labels = {
      image: "📷 Photo",
      video: "🎥 Video",
      audio: "🎵 Audio",
      document: "📄 Document",
    };

    // ======================================
    // SAVE MESSAGE IN MONGODB
    // ======================================

    if (!await contactAvailable()) {
      const error = new Error("Contact unavailable for messaging");
      error.statusCode = 403;
      throw error;
    }
    const newMessage = await Message.create({
      sender: senderId,

      receiver: receiver._id,

      text: isVoice
        ? "🎙️ Voice message"
        : text.trim() ||
          labels[messageType] ||
          "Attachment",

      messageType,

      attachment,

      // Voice Message Details
      isVoiceMessage: isVoice,

      duration: validDuration,

      // Other Message Details
      isForwarded: false,

      replyTo: null,

      status: "sent",
    });
    // Once committed, never delete the attachment due to a notification error.
    saved = true;
    try { Promise.resolve(queuePersonalNotification(newMessage)).catch(() => console.error("Media notification failed")); } catch { console.error("Media notification failed"); }

    // ======================================
    // REAL-TIME SOCKET.IO MESSAGE
    // ======================================

    try {
      const io = req.app.get("io");
      if (io) io.to(receiver._id.toString()).emit("new_message", newMessage);
    } catch { console.error("Media realtime notification failed"); }

    // Success Response
    return res.status(201).json({
      success: true,

      message: isVoice
        ? "Voice message sent successfully"
        : "Media sent successfully",

      data: newMessage,
    });

  } catch (error) {
    console.error("MEDIA UPLOAD FAILED", {
  errorType: error?.name || "UnknownError",
  providerStatus: Number(
    error?.http_code || error?.statusCode || 0
  ),
});

    // ======================================
    // REMOVE FAILED CLOUDINARY UPLOAD
    // ======================================

    if (uploaded?.attachment?.publicId && !saved) {
      try {
        await cloudinary.uploader.destroy(
          uploaded.attachment.publicId,
          {
            resource_type:
              uploaded.attachment.resourceType,

            type: "authenticated",
          }
        );

      } catch (cleanupError) {
        console.error("Media cleanup failed");
      }
    }

    return res.status(
      [400, 403].includes(error.statusCode) ? error.statusCode : 500
    ).json({
      success: false,

      message:
        error.statusCode === 403 ? "Contact unavailable for messaging"
          : error.statusCode === 400 ? "Invalid or unsupported media" : "Failed to send media",
    });
  }
};

// ======================================
// GET PRIVATE MEDIA AND VOICE MESSAGE
// ======================================

const getMedia = async (req, res) => {
  try {
    const { messageId } = req.params;

    const currentUserId = req.user._id;

    // Validate Message ID
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid message ID",
      });
    }

    // Only Sender and Receiver Can Access Media
    const message = await Message.findOne({
      _id: messageId,

      deletedFor: {
        $ne: currentUserId,
      },

      isDeletedForEveryone: {
        $ne: true,
      },

      $or: [
        {
          sender: currentUserId,
        },
        {
          receiver: currentUserId,
        },
      ],
    });

    // Check Media
    if (!message || !message.attachment?.publicId) {
      return res.status(404).json({
        success: false,
        message: "Media not found or access denied",
      });
    }

    const attachment = message.attachment;

    // ======================================
    // CLOUDINARY PRIVATE MEDIA URL
    // ======================================

    const options = {
      resource_type: attachment.resourceType,

      type: "authenticated",

      sign_url: true,

      secure: true,
    };

    if (
      attachment.resourceType !== "raw" &&
      attachment.format
    ) {
      options.format = attachment.format;
    }

    // Generate Signed URL
    const mediaUrl = cloudinary.url(
      attachment.publicId,
      options
    );

    // Fetch Private Media
    const response = await fetch(mediaUrl, {
      redirect: "error",

      signal: AbortSignal.timeout(30000),
    });

    if (!response.ok) {
      throw new Error(
        `Could not retrieve media: ${response.status}`
      );
    }

    const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
    const declaredSize = Number(response.headers?.get?.("content-length"));
    if (Number.isFinite(declaredSize) && declaredSize > MAX_MEDIA_BYTES) {
      await response.body?.cancel?.();
      return res.status(502).json({
        success: false,
        message: "Media exceeds download limit",
      });
    }

    let buffer;
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      const chunks = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > MAX_MEDIA_BYTES) {
            await reader.cancel();
            return res.status(502).json({
              success: false,
              message: "Media exceeds download limit",
            });
          }
          chunks.push(Buffer.from(value));
        }
      } finally {
        reader.releaseLock();
      }
      buffer = Buffer.concat(chunks, total);
    } else {
      buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.byteLength > MAX_MEDIA_BYTES) {
        return res.status(502).json({
          success: false,
          message: "Media exceeds download limit",
        });
      }
    }

    // ======================================
    // SECURITY HEADERS
    // ======================================

    res.setHeader(
      "Cache-Control",
      "private, no-store"
    );

    res.setHeader(
      "X-Content-Type-Options",
      "nosniff"
    );

    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; sandbox"
    );

    // Document Download
    if (message.messageType === "document") {
      res.attachment(
        attachment.fileName || "document"
      );
    } else {
      res.setHeader(
        "Content-Disposition",
        "inline"
      );
    }

    // Set Content Type
    res.setHeader(
      "Content-Type",

      attachment.mimeType ||
        "application/octet-stream"
    );

    // Return Media File
    return res.send(buffer);

  } catch (error) {
    console.error("Get Media Error:", error);

    return res.status(500).json({
      success: false,

      message: "Failed to load media",
    });
  }
};

// ======================================
// EXPORT CONTROLLERS
// ======================================

module.exports = {
  sendMediaMessage,
  getMedia,
};