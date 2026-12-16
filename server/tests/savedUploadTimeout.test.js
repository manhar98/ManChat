const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

const {
  UPLOAD_TIMEOUT,
  UploadTimeoutError,
  uploadWithTimeout,
} = require("../utils/savedUploadTimeout");

const buffer = Buffer.from("test");
const options = {
  public_id: "man-chat/media/test",
  type: "authenticated",
  resource_type: "raw",
  overwrite: false,
};

function makeUploader(handler) {
  const stream = new EventEmitter();

  stream.destroyed = false;

  stream.destroy = () => {
    stream.destroyed = true;
  };

  return {
    stream,

    uploader: {
      upload_stream(settings, callback) {
        stream.end = data => {
          handler(
            callback,
            stream,
            settings,
            data
          );
        };

        return stream;
      },
    },
  };
}

test("Default timeout is 120 seconds", () => {
  assert.equal(
    UPLOAD_TIMEOUT,
    120000
  );
});

test("Successful upload resolves normally", async () => {
  const mock = makeUploader(callback => {
    callback(null, {
      public_id: options.public_id,
    });
  });

  const result = await uploadWithTimeout(
    mock.uploader,
    options,
    buffer,
    1000
  );

  assert.equal(
    result.public_id,
    options.public_id
  );
});

test("Provider error rejects upload", async () => {
  const mock = makeUploader(callback => {
    callback(new Error("Upload failed"));
  });

  await assert.rejects(
    () => uploadWithTimeout(
      mock.uploader,
      options,
      buffer,
      1000
    ),
    /Upload failed/
  );
});

test("Timeout rejects and destroys local stream", async () => {
  const mock = makeUploader(() => {});

  await assert.rejects(
    () => uploadWithTimeout(
      mock.uploader,
      options,
      buffer,
      20
    ),
    UploadTimeoutError
  );

  assert.equal(mock.stream.destroyed, true);
});

test("Late success cannot resolve timed-out upload", async () => {
  let lateCallback;

  const mock = makeUploader(callback => {
    lateCallback = callback;
  });

  const pending = uploadWithTimeout(
    mock.uploader,
    options,
    buffer,
    20
  );

  await assert.rejects(
    pending,
    UploadTimeoutError
  );

  assert.doesNotThrow(() => {
    lateCallback(null, {
      public_id: options.public_id,
    });
  });

  await assert.rejects(
    pending,
    UploadTimeoutError
  );
});

test("Stream error handled safely", async () => {
  const mock = makeUploader((callback, stream) => {
    stream.emit(
      "error",
      new Error("Network error")
    );
  });

  await assert.rejects(
    () => uploadWithTimeout(
      mock.uploader,
      options,
      buffer,
      1000
    ),
    /Network error/
  );
});

test("Synchronous provider error handled", async () => {
  const uploader = {
    upload_stream() {
      throw new Error("Provider unavailable");
    },
  };

  await assert.rejects(
    () => uploadWithTimeout(
      uploader,
      options,
      buffer,
      1000
    ),
    /Provider unavailable/
  );
});

test("Authenticated upload settings preserved", async () => {
  const mock = makeUploader(
    (callback, stream, settings, data) => {
      assert.equal(
        settings.type,
        "authenticated"
      );

      assert.equal(
        settings.overwrite,
        false
      );

      assert.equal(
        settings.public_id,
        options.public_id
      );

      assert.equal(settings.timeout, 1000);
      assert.deepEqual(data, buffer);

      callback(null, { success: true });
    }
  );

  await uploadWithTimeout(
    mock.uploader,
    options,
    buffer,
    1000
  );
});
