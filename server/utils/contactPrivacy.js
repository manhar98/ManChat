const User = require("../models/User");

// GET BLOCKED CONTACT IDS FROM BOTH SIDES
const getBlockedContactIds = async (currentUserId) => {
  const [currentUser, blockedByUsers] =
    await Promise.all([
      User.findById(currentUserId)
        .select("_id +blockedUsers")
        .lean(),

      User.find({
        "blockedUsers.user": currentUserId,
      })
        .select("_id")
        .lean(),
    ]);

  const blockedIds = new Set();

  for (const contact of currentUser?.blockedUsers || []) {
    blockedIds.add(contact.user.toString());
  }

  for (const contact of blockedByUsers) {
    blockedIds.add(contact._id.toString());
  }

  return blockedIds;
};

// HIDE PRIVATE CONTACT INFORMATION
const hidePrivateContactInfo = (contact, blockedIds) => {
  if (!contact) return contact;

  const data =
    typeof contact.toObject === "function"
      ? contact.toObject()
      : { ...contact };

  if (blockedIds.has(String(data._id))) {
    data.profilePicture = "";
    data.phone = "";
    data.isOnline = false;
    data.lastSeen = null;
    data.about = "";
  }

  return data;
};

module.exports = {
  getBlockedContactIds,
  hidePrivateContactInfo,
};