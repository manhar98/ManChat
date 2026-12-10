
"use strict";

const BASE_URL =
  "https://api.msg91.com/api/v5/widget";

const VERIFY_TOKEN_URL =
  "https://control.msg91.com/api/v5/widget/verifyAccessToken";

// MSG91 CONFIGURATION

function getConfig() {
  const authkey =
    process.env.MSG91_AUTH_KEY?.trim();

  const widgetId =
    process.env.MSG91_WIDGET_ID?.trim();

  const tokenAuth =
    process.env.MSG91_WIDGET_TOKEN?.trim();

  if (!authkey || !widgetId || !tokenAuth) {
    throw new Error("MSG91 configuration missing");
  }

  return {
    authkey,
    widgetId,
    tokenAuth,
  };
}

// INDIAN MOBILE NUMBER VALIDATION

function normalizePhone(phone) {
  if (
    typeof phone !== "string" ||
    !/^[6-9]\d{9}$/.test(phone)
  ) {
    throw new Error(
      "Enter a valid 10 digit Indian mobile number"
    );
  }

  return `91${phone}`;
}

// MSG91 API REQUEST

async function requestMSG91(endpoint, body) {
  const { authkey, tokenAuth } = getConfig();

  if (
    !["sendOtp", "verifyOtp", "verifyAccessToken"]
      .includes(endpoint)
  ) {
    throw new Error("Invalid MSG91 endpoint");
  }

  let url = `${BASE_URL}/${endpoint}`;

  const headers = {
    "Content-Type": "application/json",
  };

  // ACCESS TOKEN VERIFICATION

  if (endpoint === "verifyAccessToken") {
    url = VERIFY_TOKEN_URL;

    body = {
      ...body,
      authkey,
    };
  } else {
    // SEND OTP AND VERIFY OTP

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

  // HANDLE MSG91 ERRORS

  if (!response.ok || data?.type !== "success") {
    const code = String(data?.code || "");

    console.error(
      "MSG91 Endpoint:",
      endpoint
    );

    console.error(
      "MSG91 HTTP Status:",
      response.status
    );

    console.error(
      "MSG91 Provider Code:",
      /^\d{1,5}$/.test(code) ? code : "N/A"
    );

    const message =
      typeof data?.message === "string"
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
    } else if (message.includes("captcha")) {
      reason = "Invalid Captcha Token";
    } else if (message.includes("expired")) {
      reason = "OTP or token expired";
    } else if (message.includes("already")) {
      reason = "OTP or token already used";
    } else if (message.includes("credit")) {
      reason = "Insufficient credits";
    } else if (message.includes("limit")) {
      reason = "Request limit reached";
    } else if (message.includes("otp")) {
      reason = "OTP verification failed";
    }

    throw new Error(
      `MSG91 ${endpoint}: ${reason}`
    );
  }

  if (
    typeof data.message !== "string" ||
    !data.message
  ) {
    throw new Error(
      `MSG91 ${endpoint}: Invalid response`
    );
  }

  return data.message;
}

// SEND REAL SMS OTP

async function sendSMSOTP(phone) {
  const identifier = normalizePhone(phone);

  const { widgetId } = getConfig();

  const requestId = await requestMSG91(
    "sendOtp",
    {
      widgetId,
      identifier,
    }
  );

  return requestId;
}

// VERIFY REAL SMS OTP

async function verifySMSOTP(
  requestId,
  otp,
  phone
) {
  const identifier = normalizePhone(phone);

  const { widgetId } = getConfig();

  if (
    typeof requestId !== "string" ||
    !requestId.trim()
  ) {
    throw new Error("Invalid OTP request ID");
  }

  if (
    typeof otp !== "string" ||
    !/^\d{6}$/.test(otp)
  ) {
    throw new Error("Invalid 6 digit OTP");
  }

  // VERIFY OTP WITH MSG91

  const accessToken = await requestMSG91(
    "verifyOtp",
    {
      widgetId,
      reqId: requestId,
      otp,
    }
  );

  // VERIFY ACCESS TOKEN ON SERVER

  const verifiedPhone = await requestMSG91(
    "verifyAccessToken",
    {
      "access-token": accessToken,
    }
  );

  // MATCH VERIFIED MOBILE NUMBER

  if (verifiedPhone !== identifier) {
    throw new Error(
      "Verified mobile number mismatch"
    );
  }

  return true;
}

// EXPORT FUNCTIONS

module.exports = {
  sendSMSOTP,
  verifySMSOTP,
};
