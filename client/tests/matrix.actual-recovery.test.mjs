
import test from "node:test";
import assert from "node:assert/strict";

import {
  recoveryClientFactory,
  prepareBackup,
  setupBackup,
  restoreBackup,
  revokeOther,
} from "../src/matrix/actualRecovery.mjs";

const key = new Uint8Array(32).fill(7);
const guard = () => {};

function fixture({
  existing = false,
  trusted = true,
} = {}) {
  let storage = existing ? "id" : null;
  let backup = existing ? { version: "1" } : null;

  let callbacks;
  let reset = 0;
  let restored = 0;
  let deleted = [];

  const info = {
    algorithm: "m.secret_storage.v1.aes-hmac-sha2",
    mac: "mac",
    iv: "iv",
  };

  const crypto = {
    isCrossSigningReady: async () => true,

    getKeyBackupInfo: async () => backup,

    createRecoveryKeyFromPassphrase: async () => ({
      privateKey: key.slice(),
      encodedPrivateKey: "test",
    }),

    bootstrapSecretStorage: async (opts) => {
      await opts.createSecretStorageKey();

      storage = "id";

      assert.ok(
        await callbacks.getSecretStorageKey({
          keys: { id: info },
        })
      );
    },

    resetKeyBackup: async () => {
      reset++;
      backup = { version: "1" };
    },

    isKeyBackupTrusted: async () => ({
      trusted,
    }),

    getActiveSessionBackupVersion: async () =>
      backup?.version,

    loadSessionBackupPrivateKeyFromSecretStorage:
      async () => {
        assert.ok(
          await callbacks.getSecretStorageKey({
            keys: { id: info },
          })
        );
      },

    restoreKeyBackup: async () => {
      restored++;

      return {
        imported: 1,
      };
    },

    getDeviceVerificationStatus: async () => ({
      isVerified: () => true,
      signedByOwner: true,
    }),
  };

  const client = recoveryClientFactory((o) => {
    callbacks = o.cryptoCallbacks;

    return {
      getSyncState: () => "SYNCING",

      getCrypto: () => crypto,

      secretStorage: {
        getDefaultKeyId: async () => storage,

        getKey: async (id) =>
          storage && id === storage
            ? [storage, info]
            : null,

        checkKey: async (k) =>
          k.every((x) => x === 7),
      },

      getUserId: () => "@alice:manchat.test",

      getDeviceId: () => "current",

      getDevices: async () => ({
        devices: [
          { device_id: "current" },
          { device_id: "old" },
        ],
      }),

      deleteDevice: async (id) => {
        deleted.push(id);
      },
    };
  })({});

  return {
    client,
    callbacks,

    stats: () => ({
      reset,
      restored,
      deleted,
    }),
  };
}

// TEST 1
test(
  "first backup uses generated key and releases callback",
  async () => {
    const f = fixture();

    const k = await prepareBackup(
      f.client,
      guard
    );

    assert.equal(
      (await setupBackup(f.client, k, guard)).version,
      "1"
    );

    assert.equal(f.stats().reset, 1);

    assert.equal(
      await f.callbacks.getSecretStorageKey({
        keys: {},
      }),
      null
    );
  }
);

// TEST 2
test("existing backup cannot be reset", async () => {
  const f = fixture({
    existing: true,
  });

  await assert.rejects(
    prepareBackup(f.client, guard)
  );

  await assert.rejects(
    setupBackup(
      f.client,
      { privateKey: key },
      guard
    )
  );

  assert.equal(f.stats().reset, 0);
});

// TEST 3
test("trusted backup restore", async () => {
  const f = fixture({
    existing: true,
  });

  assert.equal(
    (await restoreBackup(f.client, key, guard))
      .imported,
    1
  );
});

// TEST 4
test("wrong recovery key rejected", async () => {
  const f = fixture({
    existing: true,
  });

  await assert.rejects(
    restoreBackup(
      f.client,
      new Uint8Array(32),
      guard
    ),
    /does not match/
  );

  assert.equal(f.stats().restored, 0);
});

// TEST 5
test("untrusted backup rejected", async () => {
  const f = fixture({
    existing: true,
    trusted: false,
  });

  await assert.rejects(
    restoreBackup(f.client, key, guard),
    /not trusted/
  );

  assert.equal(f.stats().restored, 0);
});

// TEST 6
test("session change stops operation", async () => {
  const f = fixture();

  await assert.rejects(
    prepareBackup(f.client, () => {
      throw Error("changed");
    }),
    /changed/
  );
});

// TEST 7
test(
  "current and unknown device cannot be remotely revoked",
  async () => {
    const f = fixture();

    await assert.rejects(
      revokeOther(
        f.client,
        "current",
        "pw",
        guard
      )
    );

    await assert.rejects(
      revokeOther(
        f.client,
        "unknown",
        "pw",
        guard
      )
    );

    assert.deepEqual(
      f.stats().deleted,
      []
    );
  }
);

// TEST 8
test("other own device can be revoked", async () => {
  const f = fixture();

  await revokeOther(
    f.client,
    "old",
    "pw",
    guard
  );

  assert.deepEqual(
    f.stats().deleted,
    ["old"]
  );
});

// TEST 9
test(
  "new device recovers existing identity without permitting identity reset",
  async () => {
    const f = fixture({
      existing: true,
    });

    const c = f.client.getCrypto();

    let ready = false;

    c.isCrossSigningReady = async () => ready;

    c.userHasCrossSigningKeys = async () => true;

    c.getCrossSigningStatus = async () => ({
      privateKeysInSecretStorage: true,
    });

    c.bootstrapCrossSigning = async (opts) => {
      assert.equal(
        opts.setupNewCrossSigning,
        false
      );

      await assert.rejects(
        opts.authUploadDeviceSigningKeys(),
        /refused/
      );

      assert.ok(
        await f.callbacks.getSecretStorageKey({
          keys: {
            id: {
              algorithm:
                "m.secret_storage.v1.aes-hmac-sha2",
              mac: "mac",
              iv: "iv",
            },
          },
        })
      );

      ready = true;
    };

    assert.equal(
      (await restoreBackup(f.client, key, guard))
        .imported,
      1
    );
  }
);
