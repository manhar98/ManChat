'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const IMPORT = 'const { reserveSmsQuota } = require("../services/smsQuotaService");';
const MODEL = 'const SmsOTP = require("../models/SmsOTP");';
const MARKER = '    // SEND REAL SMS USING MSG91';
const BLOCK = `    // DAILY SMS QUOTA: reserve before contacting the SMS provider.
    const quota = await reserveSmsQuota({ phone, ip: req.ip });
    if (!quota.allowed) {
      await SmsOTP.updateOne(
        { _id: id, challengeId, state: "sending" },
        { $set: { state: "failed" } }
      );
      res.set("Retry-After", String(quota.retryAfter));
      return res.status(quota.status).json({
        success: false,
        message: quota.status === 429
          ? "OTP request limit reached. Please try again later."
          : "OTP service unavailable. Please try again later.",
        retryAfter: quota.retryAfter,
      });
    }

`;
const EXPECTED = '672fd6a29f8138a7c784dc666895360b71a0347d0fd81e8c78beb27428bc72a2';
function patch(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const text = source.replace(/\r\n/g,'\n');
  const count = (s) => text.split(s).length - 1;
  if (count(IMPORT) === 1 && count(BLOCK) === 1) return source;
  if (count(IMPORT) || count(BLOCK)) throw Error('Partial Step 7C installation');
  const start = text.indexOf('const sendOTP = async (req, res) => {');
  const end = text.indexOf('// VERIFY REAL SMS OTP',start);
  if (start < 0 || end < 0 || count(MODEL) !== 1 || count(MARKER) !== 1 || count('await sendSMSOTP(phone)') !== 1) throw Error('Unexpected controller structure');
  if (createHash('sha256').update(text.slice(start,end)).digest('hex') !== EXPECTED) throw Error('sendOTP differs from reviewed source; no changes made');
  return text.replace(MODEL,MODEL+'\n'+IMPORT).replace(MARKER,BLOCK+MARKER).replace(/\n/g,newline);
}
function main() {
  const file=path.resolve(__dirname,'../controllers/otpController.js');
  const source=fs.readFileSync(file,'utf8');
  const updated=patch(source);
  if (source===updated) return console.log('STEP 7C: ALREADY APPLIED');
  const backup=file+'.step7c.bak';
  fs.writeFileSync(backup,source,{flag:'wx'});
  fs.writeFileSync(file,updated);
  console.log('STEP 7C: APPLIED (backup: controllers/otpController.js.step7c.bak)');
}
if(require.main===module) { try { main(); } catch(e) { console.error('STEP 7C NOT COMPLETED:',e.message); process.exitCode=1; } }
module.exports={patch};
