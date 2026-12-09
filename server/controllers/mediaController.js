const { queuePersonalNotification } = require("../services/personalMessageNotification");
const mongoose = require("mongoose");
const Message = require("../models/Message");
const User = require("../models/User");
const cloudinary = require("../config/cloudinary");
const uploadMedia = require("../utils/uploadMedia");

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
      isVoiceMessage = "false",
    } = req.body;

    const senderId = req.user._id;

    // Check Voice Message
    const isVoice =
      isVoiceMessage === true ||
      isVoiceMessage === "true";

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

    // Validate Voice Message
    if (isVoice && messageType !== "audio") {
      const error = new Error(
        "Voice message must be an audio file"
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
    queuePersonalNotification(newMessage);

    saved = true;

    // ======================================
    // REAL-TIME SOCKET.IO MESSAGE
    // ======================================

    const io = req.app.get("io");

    if (io) {
      io.to(receiver._id.toString()).emit(
        "new_message",
        newMessage
      );
    }

    // Success Response
    return res.status(201).json({
      success: true,

      message: isVoice
        ? "Voice message sent successfully"
        : "Media sent successfully",

      data: newMessage,
    });

  } catch (error) {
    console.error("Media Upload Error:", error);

    // ======================================
    // REMOVE FAILED CLOUDINARY UPLOAD
    // ======================================

    if (uploaded && !saved) {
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
        console.error(
          "Media Cleanup Error:",
          cleanupError.message
        );
      }
    }

    return res.status(
      error.statusCode === 400 ? 400 : 500
    ).json({
      success: false,

      message:
        error.statusCode === 400
          ? error.message
          : "Failed to send media",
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

    // Convert Response To Buffer
    const buffer = Buffer.from(
      await response.arrayBuffer()
    );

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