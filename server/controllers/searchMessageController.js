const mongoose = require("mongoose");
const Message = require("../models/Message");

// SEARCH CHAT MESSAGES
const searchMessages = async (req, res) => {
  try {
    const { userId } = req.params;

    const {
      q = "",
      from,
      to,
      page = "1",
    } = req.query;

    const currentUserId = req.user._id;

    // Validate User ID
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    // Validate Search Text
    if (
      typeof q !== "string" ||
      q.trim().length > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid search text",
      });
    }

    const searchText = q.trim();

    if (!searchText && !from && !to) {
      return res.status(400).json({
        success: false,
        message: "Enter search text or date",
      });
    }

    // Pagination
    const currentPage = Number(page);
    const limit = 50;

    if (
      !Number.isSafeInteger(currentPage) ||
      currentPage < 1 ||
      currentPage > 1000
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid page number",
      });
    }

    const skip = (currentPage - 1) * limit;

    // Search Only Current Conversation
    const filter = {
      isDeletedForEveryone: { $ne: true },

      deletedFor: { $ne: currentUserId },

      $and: [
        {
          $or: [
            {
              sender: currentUserId,
              receiver: userId,
            },
            {
              sender: userId,
              receiver: currentUserId,
            },
          ],
        },
      ],
    };

    // Search Message Text And File Name
    if (searchText) {
      const escapedText = searchText.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      filter.$and.push({
        $or: [
          {
            text: {
              $regex: escapedText,
              $options: "i",
            },
          },
          {
            "attachment.fileName": {
              $regex: escapedText,
              $options: "i",
            },
          },
        ],
      });
    }

    // Search By Date
    if (from || to) {
      filter.createdAt = {};

      if (from) {
        const fromDate = new Date(from);

        if (Number.isNaN(fromDate.getTime())) {
          return res.status(400).json({
            success: false,
            message: "Invalid start date",
          });
        }

        filter.createdAt.$gte = fromDate;
      }

      if (to) {
        const toDate = new Date(to);

        if (Number.isNaN(toDate.getTime())) {
          return res.status(400).json({
            success: false,
            message: "Invalid end date",
          });
        }

        filter.createdAt.$lt = toDate;
      }

      if (
        from &&
        to &&
        new Date(from) >= new Date(to)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid date range",
        });
      }
    }

    // Get Search Results
    const [messages, total] = await Promise.all([
      Message.find(filter)
        .select(
          "_id sender receiver text messageType attachment.fileName createdAt isEdited"
        )
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      Message.countDocuments(filter),
    ]);

    // Success Response
    return res.status(200).json({
      success: true,

      count: messages.length,

      total,

      page: currentPage,

      totalPages: Math.ceil(total / limit),

      hasMore: currentPage * limit < total,

      data: messages,
    });

  } catch (error) {
    console.error(
      "Search Messages Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to search messages",
    });
  }
};

module.exports = {
  searchMessages,
};