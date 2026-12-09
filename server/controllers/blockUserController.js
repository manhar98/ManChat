const mongoose = require("mongoose");
const User = require("../models/User");

// ======================================
// BLOCK OR UNBLOCK USER
// ======================================

const toggleBlockUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const { action } = req.body || {};

    const currentUserId = new mongoose.Types.ObjectId(req.user._id.toString());

    // Validate User ID
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const targetUserId = new mongoose.Types.ObjectId(userId);

    // Prevent Blocking Yourself
    if (currentUserId.equals(targetUserId)) {
      return res.status(400).json({
        success: false,
        message: "You cannot block yourself",
      });
    }

    // Validate Action
    if (!["block", "unblock"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Invalid block action",
      });
    }

    // BLOCK USER
    if (action === "block") {
      const targetUser = await User.exists({
        _id: targetUserId,
      });

      if (!targetUser) {
        return res.status(404).json({
          success: false,
          message: "User not found",
        });
      }

      // Prevent Duplicate Entries
      await User.updateOne(
        {
          _id: currentUserId,

          "blockedUsers.user": {
            $ne: targetUserId,
          },
        },
        {
          $push: {
            blockedUsers: {
              user: targetUserId,
              blockedAt: new Date(),
            },
          },
        },
      );
    }

    // UNBLOCK USER
    if (action === "unblock") {
      await User.updateOne(
        {
          _id: currentUserId,
        },
        {
          $pull: {
            blockedUsers: {
              user: targetUserId,
            },
          },
        },
      );
    }

    // GET UPDATED BLOCKED USERS
    const user = await User.findById(currentUserId)
      .select({
        _id: 1,
        blockedUsers: 1,
      })
      .lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Account not found",
      });
    }

    const blockedUsers = user.blockedUsers || [];

    // CHECK BLOCK STATUS
    const isBlocked = blockedUsers.some(
      (contact) => String(contact.user) === String(targetUserId),
    );

    const blockData = {
      userId: targetUserId,
      isBlocked,
      blockedUsers,
    };

    // REFRESH CONTACT PRIVACY
    const refreshContactPrivacy = req.app.get("refreshContactPrivacy");

    if (typeof refreshContactPrivacy === "function") {
      try {
        await refreshContactPrivacy(currentUserId, targetUserId);
      } catch (privacyError) {
        console.error("Contact Privacy Error:", privacyError.message);
      }
    }

    // SOCKET.IO REAL-TIME UPDATE
    const io = req.app.get("io");

    if (io) {
      io.to(currentUserId.toString()).emit("user_blocked", blockData);
    }

    // SUCCESS RESPONSE
    return res.status(200).json({
      success: true,

      message: isBlocked
        ? "User blocked successfully"
        : "User unblocked successfully",

      data: blockData,
    });
  } catch (error) {
    console.error("Block User Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update blocked user",
    });
  }
};

// ======================================
// GET ALL BLOCKED USERS
// ======================================

const getBlockedUsers = async (req, res) => {
  try {
    const currentUserId = req.user._id;

    // GET PRIVATE BLOCKED USERS LIST
    const user = await User.findById(currentUserId)
      .select({
        _id: 1,
        blockedUsers: 1,
      })
      .lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Account not found",
      });
    }

    const blockedList = user.blockedUsers || [];

    // GET BLOCKED CONTACT IDS
    const blockedIds = blockedList
      .filter((contact) => contact.user)
      .map((contact) => contact.user);

    // GET CONTACT DETAILS SEPARATELY
    const contacts = await User.find({
      _id: {
        $in: blockedIds,
      },
    })
      .select({
        _id: 1,
        name: 1,
        phone: 1,
      })
      .lean();

    // CREATE CONTACT MAP
    const contactMap = new Map(
      contacts.map((contact) => [contact._id.toString(), contact]),
    );

    // PREPARE BLOCKED CONTACTS
    const blockedUsers = blockedList
      .filter((contact) => contact.user)
      .map((contact) => {
        const contactInfo = contactMap.get(contact.user.toString());

        if (!contactInfo) {
          return null;
        }

        return {
          _id: contact._id,

          user: contactInfo,

          blockedAt: contact.blockedAt,
        };
      })
      .filter(Boolean)
      .sort((a, b) => new Date(b.blockedAt) - new Date(a.blockedAt));

    // SUCCESS RESPONSE
    return res.status(200).json({
      success: true,

      count: blockedUsers.length,

      data: blockedUsers,
    });
  } catch (error) {
    console.error("Get Blocked Users Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load blocked users",
    });
  }
};

// ======================================
// EXPORT CONTROLLERS
// ======================================

module.exports = {
  toggleBlockUser,
  getBlockedUsers,
};
