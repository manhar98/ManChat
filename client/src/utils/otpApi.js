const API_URL = (
  import.meta.env?.VITE_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");

function retrySeconds(response, data) {
  const header = response.headers.get("Retry-After");
  if (header && /^\d+$/.test(header)) {
    const value = Number(header);
    if (Number.isSafeInteger(value) && value > 0) return value;
  } else if (header) {
    const date = Date.parse(header);
    const value = Math.ceil((date - Date.now()) / 1000);
    if (Number.isSafeInteger(value) && value > 0) return value;
  }
  return Number.isSafeInteger(data?.retryAfter) && data.retryAfter > 0
    ? data.retryAfter
    : null;
}

export function createOtpApi({
  baseUrl = API_URL,
  fetchImpl = globalThis.fetch,
  requestTimeoutMs = 45000,
} = {}) {
  const base = baseUrl.replace(/\/+$/, "");
  if (
    !Number.isSafeInteger(requestTimeoutMs) ||
    requestTimeoutMs <= 0 ||
    requestTimeoutMs > 2147483647
  ) {
    throw new Error("Invalid OTP request timeout.");
  }
  function validate(phone, purpose) {
    if (typeof phone !== "string" || !/^[6-9]\d{9}$/.test(phone)) {
      throw new Error("Enter a valid 10 digit Indian mobile number.");
    }
    if (!["register", "reset-password"].includes(purpose)) {
      throw new Error("Invalid OTP purpose.");
    }
  }
  async function post(route, body) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
    let response;
    let data;
    try {
      response = await fetchImpl(`${base}/api/otp/${route}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      });
      data = await response.json().catch(() => null);
      if (controller.signal.aborted) throw new Error("Timeout");
    } catch {
      if (controller.signal.aborted) {
        const error = new Error(
          "OTP request timed out. Check your SMS and wait before retrying.",
        );
        error.code = "OTP_TIMEOUT";
        throw error;
      }
      throw new Error("Unable to connect to ManChat server. Please try again.");
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok || data?.success !== true) {
      const error = new Error(
        typeof data?.message === "string" && data.message
          ? data.message
          : "OTP request failed. Please try again.",
      );
      error.status = response.status;
      error.retryAfter = retrySeconds(response, data);
      throw error;
    }
    return data;
  }
  async function sendOTP(phone, purpose) {
    validate(phone, purpose);
    const data = await post("send-otp", { phone, purpose });
    if (
      !Number.isSafeInteger(data.expiresIn) ||
      data.expiresIn <= 0 ||
      !Number.isSafeInteger(data.resendAfter) ||
      data.resendAfter < 0
    ) {
      throw new Error("Invalid OTP server response.");
    }
    return { expiresIn: data.expiresIn, resendAfter: data.resendAfter };
  }
  async function verifyOTP(phone, otp, purpose) {
    validate(phone, purpose);
    if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
      throw new Error("Enter a valid 6 digit OTP.");
    }
    const data = await post("verify-otp", { phone, otp, purpose });
    if (
      typeof data.verificationToken !== "string" ||
      !/^[a-f0-9]{64}$/.test(data.verificationToken)
    ) {
      throw new Error("Invalid verification response. Request a new OTP.");
    }
    return { verificationToken: data.verificationToken };
  }
  return { sendOTP, verifyOTP };
}
export const { sendOTP, verifyOTP } = createOtpApi();
