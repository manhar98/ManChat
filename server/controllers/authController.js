
const User = require("../models/User");

const OTP = require("../models/SmsOTP");

const {
  consumeGrant,
  validPhone,
} = require("../utils/otpGrant");

const {
  options,
  applyMatrixAction,
} = require("../services/matrixSessionService");

const bcrypt = require("bcryptjs");

const {
  issueToken,
  validSecret,
} = require("../utils/sessionSecurity");

// DISCONNECT EXISTING USER SOCKET SESSIONS



// REGISTER USER

const disconnect = (req, id) => {
  try {
    req.app.get("io")
      ?.in(String(id))
      .disconnectSockets(true);
  } catch {
    // HTTP session revocation remains effective
  }
};


// REGISTER USER — ADVANCED SECURITY

const registerUser = async (req, res) => {
  try {
    // VALIDATE JWT CONFIGURATION

    validSecret();

    const {
      name,
      phone,
      password,
      verificationToken,
    } = req.body || {};

    // FULL NAME VALIDATION

    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 100
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Enter a valid name (maximum 100 characters)",
      });
    }

    const fullName = name.trim();

    // INDIAN MOBILE NUMBER VALIDATION

    if (
      !validPhone(phone) ||
      !/^[6-9]\d{9}$/.test(phone)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Enter a valid 10 digit mobile number",
      });
    }

    // PASSWORD VALIDATION

    if (
      typeof password !== "string" ||
      password.length < 10 ||
      Buffer.byteLength(password, "utf8") > 72
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Password must be at least 10 characters and at most 72 UTF-8 bytes",
      });
    }

    // VERIFICATION TOKEN FORMAT

    if (
      typeof verificationToken !== "string" ||
      !/^[a-f0-9]{64}$/.test(verificationToken)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Verify a new OTP before registration",
      });
    }

    // ATOMIC SINGLE-USE OTP VERIFICATION

    const verified = await consumeGrant(OTP, {
      phone,
      purpose: "register",
      token: verificationToken,
      retainChallenge: true,
    });

    if (!verified) {
      return res.status(400).json({
        success: false,
        message:
          "Verify a new OTP before registration",
      });
    }

    // CHECK EXISTING ACCOUNT
    // ONLY AFTER MOBILE VERIFICATION

    const existingUser = await User.findOne({
      phone,
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message:
          "Mobile number already registered",
      });
    }

    // SECURE PASSWORD HASHING

    const hashedPassword = await bcrypt.hash(
      password,
      12
    );

    // CREATE VERIFIED USER

    const user = await User.create({
      name: fullName,
      phone,
      password: hashedPassword,
      isPhoneVerified: true,
    });

    // GENERATE SECURE SESSION TOKEN

    const token = issueToken(user);

    // SUCCESS RESPONSE

    return res.status(201).json({
      success: true,
      message: "Registration successful",

      user: {
        id: user._id,
        name: user.name,
        phone: user.phone,
        profilePicture: user.profilePicture,
        isPhoneVerified: user.isPhoneVerified,
      },

      token,
    });

  } catch (error) {

    // HANDLE DUPLICATE PHONE DATABASE RACE

    if (
      error?.code === 11000 &&
      (
        error.keyPattern?.phone === 1 ||
        Object.hasOwn(
          error.keyValue || {},
          "phone"
        )
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Mobile number already registered",
      });
    }

    // DO NOT EXPOSE INTERNAL ERROR DETAILS

    return res.status(500).json({
      success: false,
      message: "Authentication service failed",
    });
  }
};



// DISCONNECT EXISTING USER SOCKET SESSIONS




// LOGIN USER

// DUMMY PASSWORD HASH
// Used to reduce account enumeration timing differences

const DUMMY_PASSWORD_HASH =
  "$2b$12$abcdefghijklmnopqrstuumdMP14O4anTEP99ADZcyRjdWh/pWp9y";

// LOGIN USER — ADVANCED SECURITY

const loginUser = async (req, res) => {
  try {
    // VALIDATE JWT CONFIGURATION

    validSecret();

    const { phone, password } = req.body || {};

    // MOBILE NUMBER VALIDATION

    if (!validPhone(phone)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid 10 digit mobile number",
      });
    }

    // PASSWORD VALIDATION

    if (
      typeof password !== "string" ||
      !password ||
      Buffer.byteLength(password, "utf8") > 72
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid password",
      });
    }

    // FIND ACCOUNT

    const user = await User.findOne({
      phone,
    });

    // PASSWORD COMPARISON
    // Perform bcrypt work even if account does not exist

    const passwordHash =
      user?.password || DUMMY_PASSWORD_HASH;

    const isPasswordCorrect = await bcrypt.compare(
      password,
      passwordHash
    );

    // GENERIC INVALID CREDENTIALS RESPONSE

    if (!user || !isPasswordCorrect) {
      return res.status(401).json({
        success: false,
        message: "Invalid phone number or password",
      });
    }

    // UNVERIFIED ACCOUNT PROTECTION

    if (user.isPhoneVerified !== true) {
      return res.status(403).json({
        success: false,
        message: "Please verify your mobile number first",
      });
    }

    // BLOCKED ACCOUNT PROTECTION

    if (user.isBlocked === true) {
      return res.status(403).json({
        success: false,
        message: "Your account is blocked",
      });
    }

    // GENERATE SECURE JWT TOKEN

    const token = issueToken(user);

    // SUCCESS RESPONSE

    return res.status(200).json({
      success: true,
      message: "Login successful",

      user: {
        id: user._id,
        name: user.name,
        phone: user.phone,
        profilePicture: user.profilePicture,
        about: user.about,
        isPhoneVerified: user.isPhoneVerified,
      },

      token,
    });

  } catch (error) {
    // NEVER EXPOSE INTERNAL ERROR DETAILS

    return res.status(500).json({
      success: false,
      message: "Authentication service failed",
    });
  }
};


// RESET PASSWORD
const resetPassword = async (req, res) => {
  const rejectGrant = () => res.status(400).json({
    success: false,
    message: "Verify a new OTP before resetting password",
  });

  try {
    const { phone, password, verificationToken } = req.body || {};

    if (!validPhone(phone) || !/^[6-9]\d{9}$/.test(phone)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid 10 digit Indian mobile number",
      });
    }

    if (typeof password !== "string" || password.length < 10 ||
        Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 10 characters and at most 72 UTF-8 bytes",
      });
    }

    if (typeof verificationToken !== "string" ||
        !/^[a-f0-9]{64}$/.test(verificationToken)) {
      return rejectGrant();
    }

    let matrixOption;
    try {
      matrixOption = options(req.body || {}, true);
    } catch {
      return res.status(400).json({
        success: false,
        message: "Invalid Matrix recovery confirmation or password",
      });
    }

    // Authenticate the recovery request before account lookup or bcrypt work.
    if (!await consumeGrant(OTP, {
      phone,
      purpose: "reset-password",
      token: verificationToken,
      retainChallenge: true,
    })) {
      return rejectGrant();
    }

    const user = await User.findOne({ phone });
    if (!user) return rejectGrant();

    // Optimistic concurrency: do not overwrite a newer password/session update.
    const sessionVersion = user.sessionVersion ?? 0;
    if (!Number.isSafeInteger(sessionVersion) || sessionVersion < 0 ||
        sessionVersion >= Number.MAX_SAFE_INTEGER) {
      return res.status(409).json({
        success: false,
        message: "Account changed; request a new OTP",
      });
    }
    const versionFilter = sessionVersion === 0
      ? { $or: [{ sessionVersion: 0 }, { sessionVersion: { $exists: false } }] }
      : { sessionVersion };

    const hashedPassword = await bcrypt.hash(password, 12);
    const result = await User.updateOne(
      { _id: user._id, ...versionFilter },
      { $set: { password: hashedPassword }, $inc: { sessionVersion: 1 } }
    );

    if (result.matchedCount !== 1) {
      return res.status(409).json({
        success: false,
        message: "Account changed; request a new OTP",
      });
    }

    disconnect(req, user._id);

    // The ManChat password has already changed. Do not report it as failed
    // merely because optional Matrix recovery failed or timed out.
    let matrixStatus;
    try {
      matrixStatus = await applyMatrixAction(user._id, matrixOption);
    } catch {
      matrixStatus = matrixOption ? "unconfirmed" : "not-requested";
    }

    return res.status(200).json({
      success: true,
      matrixStatus,
      message: matrixStatus === "unconfirmed"
        ? "ManChat password reset successful; Matrix reset unconfirmed. Contact administrator before retrying."
        : "Password reset successful. Please login with your new password.",
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Authentication service failed",
    });
  }
};

const logoutAll = async (req,res) => {
  try {
    let matrixOption;try{matrixOption=options(req.body||{});}catch{return res.status(400).json({success:false,message:"Explicit Matrix recovery confirmation required"});}
    const {verifyToken,bearer,allowed}=require('../utils/sessionSecurity');
    const claims=verifyToken(bearer(req.headers.authorization));
    if(matrixOption){
      const password=req.body?.currentPassword;
      if(typeof password!=='string'||!password||Buffer.byteLength(password,'utf8')>72)return res.status(400).json({success:false,message:"Current ManChat password required"});
      const user=await User.findById(req.user._id);
      if(!allowed(user,claims)||!await bcrypt.compare(password,user.password))return res.status(401).json({success:false,message:"Authentication failed"});
    }
    const versionFilter=claims.sv===0?{$or:[{sessionVersion:0},{sessionVersion:{$exists:false}}]}:{sessionVersion:claims.sv};
    const result = await User.updateOne({_id:req.user._id,isBlocked:{$ne:true},isPhoneVerified:true,...versionFilter}, {$inc:{sessionVersion:1}});
    if (!result.matchedCount) return res.status(401).json({success:false,message:"Account unavailable"});
    disconnect(req,req.user._id);
    const matrixStatus=await applyMatrixAction(req.user._id,matrixOption);
    return res.json({success:true,matrixStatus,message:matrixStatus==='unconfirmed'?"ManChat sessions revoked; Matrix revocation unconfirmed. Contact administrator.":"ManChat sessions revoked"});
  } catch { return res.status(503).json({success:false,message:"Session service unavailable"}); }
};

module.exports = {
  logoutAll,
  registerUser,
  loginUser,
  resetPassword,
};
