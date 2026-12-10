"use strict";

const BASE_URL = "https://api.msg91.com/api/v5/widget";

// MSG91 CONFIGURATION

function getConfig() {
  const authkey = process.env.MSG91_AUTH_KEY;
  const widgetId = process.env.MSG91_WIDGET_ID;

  if (!authkey || !widgetId) {
    throw new Error("MSG91 configuration is missing");
  }

  return { authkey, widgetId };
}

// INDIAN MOBILE NUMBER VALIDATION

function normalizePhone(phone) {
  if (typeof phone !== "string" || !/^[6-9]\d{9}$/.test(phone)) {
    throw new Error("Enter a valid 10 digit Indian mobile number");
  }

  return `91${phone}`;
}

// MSG91 API REQUEST

async function requestMSG91(endpoint, body) {
  const { authkey } = getConfig();

  const response = await fetch(`${BASE_URL}/${endpoint}`, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",
      authkey,
    },

    body: JSON.stringify(body),

    redirect: "error",

    signal: AbortSignal.timeout(15000),
  });

  const data = await response.json();

  if (!response.ok || data.type !== "success") {
    const providerMessage =
      typeof data.message === "string" ? data.message : "";

    const normalized = providerMessage.toLowerCase().replace(/[^a-z]/g, "");

    let reason = "Unknown MSG91 error";

    if (normalized.includes("captcha")) {
      reason = "Invalid Captcha Token";
    } else if (normalized.includes("widget")) {
      reason = "Invalid Widget or Widget ID";
    } else if (
      normalized.includes("auth") ||
      normalized.includes("permission") ||
      normalized.includes("accessdenied")
    ) {
      reason = "Authentication or Permission Failure";
    } else if (
      normalized.includes("mobile") ||
      normalized.includes("identifier")
    ) {
      reason = "Invalid Mobile Number";
    } else if (normalized.includes("credit")) {
      reason = "Insufficient Credits";
    } else if (normalized.includes("limit")) {
      reason = "Request Limit Reached";
    }

    console.log(
      "MSG91 Response Type:",
      ["success", "error", "failed"].includes(data.type)
        ? data.type
        : "Unexpected response type",
    );

    console.log(
      "MSG91 Error Code:",
      /^\d{1,5}$/.test(String(data.code)) ? data.code : "Not available",
    );

    const error = new Error(`MSG91 ${endpoint} failed: ${reason}`);

    error.status = response.status;

    throw error;
  }

  return data;
}

// SEND SMS OTP

async function sendSMSOTP(phone) {
  const { widgetId } = getConfig();

  const data = await requestMSG91("sendOtp", {
    widgetId,
    identifier: normalizePhone(phone),
  });

  if (typeof data.message !== "string" || !data.message) {
    throw new Error("MSG91 request ID missing");
  }

  return data.message;
}

// VERIFY SMS OTP

async function verifySMSOTP(requestId, otp, phone) {
  const { widgetId } = getConfig();

  if (
    typeof requestId !== "string" ||
    !requestId ||
    typeof otp !== "string" ||
    !/^\d{6}$/.test(otp)
  ) {
    throw new Error("Invalid OTP request");
  }

  const data = await requestMSG91("verifyOtp", {
    widgetId,
    reqId: requestId,
    otp,
  });

  const accessToken = data.message;

  if (typeof accessToken !== "string" || !accessToken) {
    throw new Error("MSG91 access token missing");
  }

  // SERVER SIDE TOKEN VERIFICATION

  const verified = await requestMSG91("verifyAccessToken", {
    "access-token": accessToken,
  });

  // VERIFY THE ACTUAL MOBILE NUMBER

  if (String(verified.message) !== normalizePhone(phone)) {
    throw new Error("Verified mobile number mismatch");
  }

  return true;
}

// EXPORT FUNCTIONS

module.exports = {
  sendSMSOTP,
  verifySMSOTP,
};
