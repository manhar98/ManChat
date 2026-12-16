const UPLOAD_TIMEOUT = 120 * 1000;

class UploadTimeoutError extends Error {
  constructor() {
    super("Cloudinary upload timed out");
    this.name = "UploadTimeoutError";
    this.statusCode = 504;
  }
}

function uploadWithTimeout(
  uploader,
  options,
  buffer,
  timeoutMs = UPLOAD_TIMEOUT
) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let stream;
    let timer;

    function finish(error, result) {
      if (settled) return;

      settled = true;
      clearTimeout(timer);

      if (error) {
        reject(error);
      } else {
        resolve(result);
      }
    }

    timer = setTimeout(() => {
      finish(new UploadTimeoutError());

      try {
        stream?.destroy();
      } catch {
        // Remote upload outcome remains unknown.
      }
    }, timeoutMs);

    try {
      stream = uploader.upload_stream(
        {
          ...options,
          timeout: timeoutMs,
        },
        finish
      );

      stream.on("error", error => {
        finish(error);
      });

      if (!settled) {
        stream.end(buffer);
      }

    } catch (error) {
      finish(error);
    }
  });
}

module.exports = {
  UPLOAD_TIMEOUT,
  UploadTimeoutError,
  uploadWithTimeout,
};
