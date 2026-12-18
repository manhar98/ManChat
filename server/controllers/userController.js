const User = require("../models/User");

const {
  getBlockedContactIds,
  hidePrivateContactInfo,
} = require("../utils/contactPrivacy");

// SEARCH REGISTERED USERS
const searchUsers = async (req, res) => {
  try {
    const { search } = req.query;

    if (
      typeof search !== "string" ||
      !search.trim() ||
      search.trim().length > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid name or phone number",
      });
    }

    const trimmed = search.trim();
    const isExactPhone = /^\d{10}$/.test(trimmed);

    if (!isExactPhone && trimmed.length < 3) {
      return res.status(200).json({
        success: true,
        count: 0,
        users: [],
      });
    }

    const searchValue = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const currentUserId = req.user._id;

    const blockedIds =
      await getBlockedContactIds(currentUserId);

    const matchCondition = isExactPhone
      ? { phone: trimmed }
      : {
          name: {
            $regex: searchValue,
            $options: "i",
          },
        };

    const users = await User.find({
      _id: { $ne: currentUserId },

      isBlocked: false,

      isPhoneVerified: true,

      ...matchCondition,
    })
      .select(
        "name phone profilePicture about isOnline lastSeen"
      )
      .limit(20)
      .lean();

    const onlineUsers = req.app.get("onlineUsers");

    const safeUsers = users.map((contact) => {
      const data = {
        ...contact,
        phone: isExactPhone && contact.phone === trimmed ? contact.phone : "",

        isOnline: onlineUsers
          ? onlineUsers.has(String(contact._id))
          : Boolean(contact.isOnline),
      };

      return hidePrivateContactInfo(
        data,
        blockedIds
      );
    });

    return res.status(200).json({
      success: true,
      count: safeUsers.length,
      users: safeUsers,
    });

  } catch (error) {
    console.error("SEARCH USERS ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "User search failed",
    });
  }
};

module.exports = {
  searchUsers,
};