
const { OTP, generateOTP } = require("../models/OTP");
const { issueGrant, validPhone } = require("../utils/otpGrant");

// SEND OTP
const sendOTP = async (req, res) => {
  try {
    const { phone, purpose } = req.body || {};
    if (process.env.NODE_ENV === "production") return res.status(503).json({success:false,message:"SMS OTP delivery is not configured"});

    if (!phone || !purpose) {
      return res.status(400).json({
        success: false,
        message: "Phone and purpose are required",
      });
    }

    if (!["register", "reset-password"].includes(purpose)) {
      return res.status(400).json({
        success: false,
        message: "Invalid OTP purpose",
      });
    }

    if (!validPhone(phone)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid 10 digit mobile number",
      });
    }

    const otp = generateOTP();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    // Remove previous OTP for same purpose
    await OTP.deleteMany({ phone, purpose });

    await OTP.create({
      phone,
      otp,
      purpose,
      expiresAt,
      isVerified: false,
    });

    if (process.env.NODE_ENV !== "production") {
      console.log("Development OTP:", otp);
    }

    return res.status(201).json({
      success: true,
      message: "OTP generated successfully",
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// VERIFY OTP
const verifyOTP = async (req, res) => {
  try {
    const { phone, otp, purpose } = req.body || {};

    if (!phone || !otp || !purpose) {
      return res.status(400).json({
        success: false,
        message: "Phone, OTP and purpose are required",
      });
    }

    if (!["register", "reset-password"].includes(purpose)) {
      return res.status(400).json({
        success: false,
        message: "Invalid OTP purpose",
      });
    }

    const verificationToken = await issueGrant(OTP,{phone,purpose,otp});
    if (!verificationToken) return res.status(400).json({success:false,message:"Invalid or expired OTP"});
    res.set('Cache-Control','no-store');

    return res.status(200).json({
      success: true,
      message: "OTP verified successfully",
      verificationToken,
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

module.exports = {
  sendOTP,
  verifyOTP,
};
