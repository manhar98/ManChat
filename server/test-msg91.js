
"use strict";

const path = require("node:path");

require("dotenv").config({
  path: path.join(__dirname, ".env"),
  override: true,
  quiet: true,
});

const readline = require("node:readline/promises");

const BASE_URL =
  "https://api.msg91.com/api/v5/widget";

const authkey =
  process.env.MSG91_AUTH_KEY?.trim();

const widgetId =
  process.env.MSG91_WIDGET_ID?.trim();

const tokenAuth =
  process.env.MSG91_WIDGET_TOKEN?.trim();

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

// MSG91 API REQUEST


async function request(
  endpoint,
  body,
  useAuthKey = false
) {
  const headers = {
    "Content-Type": "application/json",
  };

  let url = `${BASE_URL}/${endpoint}`;

  if (endpoint === "verifyAccessToken") {
    url =
      "https://control.msg91.com/api/v5/widget/verifyAccessToken";

    body = {
      ...body,
      authkey,
    };
  } else if (useAuthKey) {
    headers.authkey = authkey;
  } else {
    body = {
      ...body,
      tokenAuth,
    };
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });

  const data = await response.json();

  if (!response.ok || data.type !== "success") {
    console.log("HTTP Status:", response.status);

    const code = String(data.code || "");

    console.log(
      "Provider Code:",
      /^\d{1,5}$/.test(code) ? code : "N/A"
    );

    const message =
      typeof data.message === "string"
        ? data.message.toLowerCase()
        : "";

    let reason = "Provider rejected request";

    if (
      message.includes("auth") ||
      message.includes("password")
    ) {
      reason = "Authentication failure";
    } else if (message.includes("permission")) {
      reason = "Permission denied";
    } else if (message.includes("already")) {
      reason = "Token already verified";
    } else if (message.includes("expired")) {
      reason = "Token expired";
    }

    throw new Error(`${endpoint}: ${reason}`);
  }

  if (
    typeof data.message !== "string" ||
    !data.message
  ) {
    throw new Error(`${endpoint}: Invalid response`);
  }

  return data.message;
}


// COMPLETE OTP TEST

async function main() {
  console.log("");
  console.log("==============================");
  console.log(" MANCHAT COMPLETE OTP TEST");
  console.log("==============================");

  try {
    if (!authkey || !widgetId || !tokenAuth) {
      throw new Error("MSG91 configuration missing");
    }

    const phone = (
      await rl.question(
        "Enter your mobile number: "
      )
    ).trim();

    if (!/^[6-9]\d{9}$/.test(phone)) {
      throw new Error("Invalid mobile number");
    }

    const identifier = `91${phone}`;

    // STEP 1: SEND OTP

    console.log("\nSending SMS OTP...");

    const requestId = await request(
      "sendOtp",
      {
        widgetId,
        identifier,
      }
    );

    console.log("SMS SEND REQUEST: PASS");

    // STEP 2: VERIFY OTP

    const otp = (
      await rl.question(
        "Enter received SMS OTP: "
      )
    ).trim();

    if (!/^\d{6}$/.test(otp)) {
      throw new Error("Enter a valid 6 digit OTP");
    }

    console.log("\nVerifying OTP...");

    const accessToken = await request(
      "verifyOtp",
      {
        widgetId,
        reqId: requestId,
        otp,
      }
    );

    console.log("OTP VERIFICATION: PASS");

    // STEP 3: VERIFY ACCESS TOKEN

    console.log("\nVerifying access token...");

    const verifiedPhone = await request(
      "verifyAccessToken",
      {
        "access-token": accessToken,
      },
      true
    );

    // STEP 4: MATCH VERIFIED MOBILE NUMBER

    if (verifiedPhone !== identifier) {
      throw new Error(
        "Verified mobile number mismatch"
      );
    }

    console.log("ACCESS TOKEN VERIFICATION: PASS");
    console.log("MOBILE NUMBER MATCH: PASS");

    console.log("");
    console.log("==============================");
    console.log(" COMPLETE MSG91 OTP TEST: PASS");
    console.log("==============================");

  } catch (error) {
    console.error("\nMSG91 ERROR:", error.message);
    console.error("COMPLETE OTP TEST: FAIL");

    process.exitCode = 1;
  } finally {
    rl.close();
  }
}

main();
