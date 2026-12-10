
"use strict";

const mongoose = require("mongoose");
const dns = require("node:dns");

// MONGODB CONNECTION

const connectDB = async () => {
  try {
    const uri = process.env.MONGO_URI?.trim();

    if (!uri) {
      throw new Error("MONGO_URI is required");
    }

    // OPTIONAL LOCAL DNS FIX

    const useGoogleDNS =
      process.env.MONGO_GOOGLE_DNS === "true";

    if (
      useGoogleDNS &&
      process.env.NODE_ENV !== "production"
    ) {
      dns.setServers([
        "8.8.8.8",
        "8.8.4.4",
      ]);

      console.log(
        "MongoDB Google DNS Enabled"
      );
    }

    // CONNECTION POOL & TIMEOUTS

    await mongoose.connect(uri, {
      maxPoolSize: 20,
      minPoolSize: 0,

      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      waitQueueTimeoutMS: 10000,

      maxIdleTimeMS: 60000,
    });

    console.log(
      "MongoDB Connected Successfully!"
    );

    return mongoose.connection;

  } catch (error) {
    console.error(
      "MongoDB Connection Failed"
    );

    if (
      process.env.NODE_ENV !== "production"
    ) {
      console.error(
        "Error Type:",
        error.name
      );
    }

    throw error;
  }
};

module.exports = connectDB;
