"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const file = path.resolve("controllers/authController.js");
const testFile = path.resolve("tests/password-reset.security.test.js");
const replacement = "const resetPassword = async (req, res) => {\n  const rejectGrant = () => res.status(400).json({\n    success: false,\n    message: \"Verify a new OTP before resetting password\",\n  });\n\n  try {\n    const { phone, password, verificationToken } = req.body || {};\n\n    if (!validPhone(phone) || !/^[6-9]\\d{9}$/.test(phone)) {\n      return res.status(400).json({\n        success: false,\n        message: \"Enter a valid 10 digit Indian mobile number\",\n      });\n    }\n\n    if (typeof password !== \"string\" || password.length < 10 ||\n        Buffer.byteLength(password, \"utf8\") > 72) {\n      return res.status(400).json({\n        success: false,\n        message: \"Password must be at least 10 characters and at most 72 UTF-8 bytes\",\n      });\n    }\n\n    if (typeof verificationToken !== \"string\" ||\n        !/^[a-f0-9]{64}$/.test(verificationToken)) {\n      return rejectGrant();\n    }\n\n    let matrixOption;\n    try {\n      matrixOption = options(req.body || {}, true);\n    } catch {\n      return res.status(400).json({\n        success: false,\n        message: \"Invalid Matrix recovery confirmation or password\",\n      });\n    }\n\n    // Authenticate the recovery request before account lookup or bcrypt work.\n    if (!await consumeGrant(OTP, {\n      phone,\n      purpose: \"reset-password\",\n      token: verificationToken,\n      retainChallenge: true,\n    })) {\n      return rejectGrant();\n    }\n\n    const user = await User.findOne({ phone });\n    if (!user) return rejectGrant();\n\n    // Optimistic concurrency: do not overwrite a newer password/session update.\n    const sessionVersion = user.sessionVersion ?? 0;\n    if (!Number.isSafeInteger(sessionVersion) || sessionVersion < 0 ||\n        sessionVersion >= Number.MAX_SAFE_INTEGER) {\n      return res.status(409).json({\n        success: false,\n        message: \"Account changed; request a new OTP\",\n      });\n    }\n    const versionFilter = sessionVersion === 0\n      ? { $or: [{ sessionVersion: 0 }, { sessionVersion: { $exists: false } }] }\n      : { sessionVersion };\n\n    const hashedPassword = await bcrypt.hash(password, 12);\n    const result = await User.updateOne(\n      { _id: user._id, ...versionFilter },\n      { $set: { password: hashedPassword }, $inc: { sessionVersion: 1 } }\n    );\n\n    if (result.matchedCount !== 1) {\n      return res.status(409).json({\n        success: false,\n        message: \"Account changed; request a new OTP\",\n      });\n    }\n\n    disconnect(req, user._id);\n\n    // The ManChat password has already changed. Do not report it as failed\n    // merely because optional Matrix recovery failed or timed out.\n    let matrixStatus;\n    try {\n      matrixStatus = await applyMatrixAction(user._id, matrixOption);\n    } catch {\n      matrixStatus = matrixOption ? \"unconfirmed\" : \"not-requested\";\n    }\n\n    return res.status(200).json({\n      success: true,\n      matrixStatus,\n      message: matrixStatus === \"unconfirmed\"\n        ? \"ManChat password reset successful; Matrix reset unconfirmed. Contact administrator before retrying.\"\n        : \"Password reset successful. Please login with your new password.\",\n    });\n  } catch {\n    return res.status(500).json({\n      success: false,\n      message: \"Authentication service failed\",\n    });\n  }\n};";
if (!fs.existsSync(file) || !fs.existsSync(testFile)) {
  throw Error("Run from ManChat/server. Controller or test file missing. No files changed.");
}
const original = fs.readFileSync(file, "utf8");
const starts = [...original.matchAll(/^const resetPassword\s*=\s*async\s*\(req,\s*res\)\s*=>\s*\{/gm)];
const ends = [...original.matchAll(/^const logoutAll\s*=/gm)];
if (starts.length !== 1 || ends.length !== 1 || ends[0].index <= starts[0].index) throw Error("Unexpected controller layout. No files changed.");
const old = original.slice(starts[0].index, ends[0].index).trim();
if (!old.endsWith("};") || !old.includes("consumeGrant(OTP,") || !old.includes("retainChallenge: true") || !old.includes("applyMatrixAction(")) throw Error("Unexpected resetPassword layout. No files changed.");
const updated = original.slice(0, starts[0].index) + replacement + "\n\n" + original.slice(ends[0].index);
const syntax = spawnSync(process.execPath, ["--check", "-"], { input: updated, encoding: "utf8" });
if (syntax.status !== 0) throw Error(syntax.stderr || "Syntax check failed. No files changed.");
if (old.replace(/\r\n/g, "\n") !== replacement) {
  const backup = file + ".step6d-fix." + Date.now() + ".bak";
  fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
  fs.writeFileSync(file, updated);
  console.log("Backup:", backup);
  console.log("RESET PASSWORD UPDATE: DONE");
} else console.log("RESET PASSWORD: ALREADY UPDATED");
const saved = fs.readFileSync(file, "utf8");
if (!saved.includes(replacement) && !saved.replace(/\r\n/g, "\n").includes(replacement)) throw Error("Controller verification failed");
console.log("ACTUAL CONTROLLER CODE: VERIFIED");
console.log("SYNTAX CHECK: PASS");
console.log("Running existing tests without modifying them...");
const result = spawnSync(process.execPath, ["--test", testFile], { stdio: "inherit" });
process.exitCode = result.status ?? 1;
