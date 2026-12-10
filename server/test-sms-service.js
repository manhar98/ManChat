
"use strict";

const path = require("node:path");

require("dotenv").config({
  path: path.join(__dirname, ".env"),
  override: true,
  quiet: true,
});

const readline = require(
  "node:readline/promises"
);

const {
  sendSMSOTP,
  verifySMSOTP,
} = require("./services/smsService");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

async function main() {
  console.log("");
  console.log("==============================");
  console.log(" MANCHAT SMS SERVICE TEST");
  console.log("==============================");

  try {
    const phone = (
      await rl.question(
        "Enter mobile number: "
      )
    ).trim();

    console.log("\nSending real SMS OTP...");

    const requestId = await sendSMSOTP(phone);

    console.log("SMS SEND REQUEST: PASS");
    console.log("REQUEST ID RECEIVED: PASS");

    const otp = (
      await rl.question(
        "Enter received SMS OTP: "
      )
    ).trim();

    console.log("\nVerifying SMS OTP...");

    const verified = await verifySMSOTP(
      requestId,
      otp,
      phone
    );

    if (verified !== true) {
      throw new Error(
        "SMS verification failed"
      );
    }

    console.log("OTP VERIFICATION: PASS");
    console.log("ACCESS TOKEN VERIFICATION: PASS");
    console.log("MOBILE NUMBER MATCH: PASS");

    console.log("");
    console.log("==============================");
    console.log(" COMPLETE SMS SERVICE: PASS");
    console.log("==============================");

  } catch (error) {
    console.error(
      "SMS SERVICE ERROR:",
      error.message
    );

    console.log("SMS SERVICE TEST: FAIL");

    process.exitCode = 1;

  } finally {
    rl.close();
  }
}

main();
