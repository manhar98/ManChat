
const User = require("../models/User");
const { OTP } = require("../models/OTP");
const { consumeGrant, validPhone } = require("../utils/otpGrant");
const {options,applyMatrixAction}=require("../services/matrixSessionService");
const bcrypt = require("bcryptjs");
const { issueToken, validSecret } = require("../utils/sessionSecurity");
const disconnect = (req, id) => { try { req.app.get("io")?.in(String(id)).disconnectSockets(true); } catch { /* HTTP revocation remains effective */ } };

// REGISTER USER
const registerUser = async (req, res) => {
  try {
    validSecret();
    const { name, phone, password, verificationToken } = req.body || {};

    if (typeof name !== "string" || !name.trim() || !validPhone(phone) || typeof password !== "string") {
      return res.status(400).json({
        success: false,
        message: "Please fill all fields",
      });
    }

    if (password.length < 10 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 10 characters and at most 72 UTF-8 bytes",
      });
    }

    const existingUser = await User.findOne({ phone });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "Mobile number already registered",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    if (!await consumeGrant(OTP,{phone,purpose:'register',token:verificationToken})) {
      return res.status(400).json({success:false,message:'Verify a new OTP before registration'});
    }

    const user = await User.create({
      name,
      phone,
      password: hashedPassword,
      isPhoneVerified: true,
    });

    const token = issueToken(user);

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
    return res.status(500).json({
      success: false,
      message: "Authentication service failed",
    });
  }
};

// LOGIN USER
const loginUser = async (req, res) => {
  try {
    const { phone, password } = req.body || {};

    if (!validPhone(phone) || typeof password !== "string" || !password || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        success: false,
        message: "Phone and password are required",
      });
    }

    const user = await User.findOne({ phone });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid phone number or password",
      });
    }

    const isPasswordCorrect = await bcrypt.compare(
      password,
      user.password
    );

    if (!isPasswordCorrect) {
      return res.status(401).json({
        success: false,
        message: "Invalid phone number or password",
      });
    }

    if (!user.isPhoneVerified) {
      return res.status(403).json({
        success: false,
        message: "Please verify your mobile number first",
      });
    }

    if (user.isBlocked) {
      return res.status(403).json({
        success: false,
        message: "Your account is blocked",
      });
    }

    const token = issueToken(user);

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
    return res.status(500).json({
      success: false,
      message: "Authentication service failed",
    });
  }
};

// RESET PASSWORD
const resetPassword = async (req, res) => {
  try {
    const { phone, password, verificationToken } = req.body || {};
    let matrixOption;try{matrixOption=options(req.body||{},true);}catch{return res.status(400).json({success:false,message:"Invalid Matrix recovery confirmation or password"});}

    if (!validPhone(phone) || typeof password !== "string") {
      return res.status(400).json({
        success: false,
        message: "Phone and new password are required",
      });
    }

    if (password.length < 10 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 10 characters and at most 72 UTF-8 bytes",
      });
    }

    const user = await User.findOne({ phone });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    if (!await consumeGrant(OTP,{phone,purpose:'reset-password',token:verificationToken})) {
      return res.status(400).json({success:false,message:'Verify a new OTP before resetting password'});
    }

    const result = await User.updateOne({ _id: user._id }, { $set: { password: hashedPassword }, $inc: { sessionVersion: 1 } });
    if (!result.matchedCount) return res.status(409).json({success:false,message:"Account changed; retry"});
    disconnect(req, user._id);
    const matrixStatus=await applyMatrixAction(user._id,matrixOption);

    return res.status(200).json({
      success: true,
      matrixStatus,
      message: matrixStatus==='unconfirmed'?"ManChat password reset successful; Matrix reset unconfirmed. Contact administrator before retrying.":"Password reset successful. Please login with your new password.",
    });
  } catch (error) {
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
