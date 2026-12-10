
import { createClient } from "matrix-js-sdk";
import { localCryptoPilotAllowed } from "./matrixEndpoint.mjs";
const pilotAllowed = () => localCryptoPilotAllowed({dev: import.meta.env.DEV, hostname: location.hostname, secure: window.isSecureContext});

import {
  OnlySignedDevicesIsolationMode,
} from "matrix-js-sdk/lib/crypto-api/index.js";

import {
  recoveryClientFactory,
} from "./actualRecovery.mjs";

import {
  makeManager,
  linkedAccount,
  KEY,
} from "./productionCrypto.mjs";

const api = (
  import.meta.env.VITE_API_URL ||
  "http://localhost:5000"
).replace(/\/$/, "");

// CURRENT MANCHAT IDENTITY

function getIdentity() {
  let user;

  try {
    user = JSON.parse(
      localStorage.getItem("user")
    );
  } catch {
    user = null;
  }

  return {
    account: String(
      user?._id || user?.id || ""
    ),

    token: localStorage.getItem("token"),
  };
}

// EXISTING SECURE MATRIX MANAGER

const manager = makeManager({
  watchMs: 15000,

  createClient:
    recoveryClientFactory(createClient),

  strictMode: () =>
    new OnlySignedDevicesIsolationMode(),

  storage: sessionStorage,

  locks: navigator.locks,

  secure: pilotAllowed,

  identity: getIdentity,

  getLink: (token) =>
    linkedAccount(api, token),
});

// CONNECTION MANAGEMENT

let pendingOpen = null;
let closeTask = null;

let closing = false;
let automaticPaused = false;

const attemptedSessions = new Set();

// READ MATCHING SAVED SESSION

function savedSession() {
  try {
    const current = getIdentity();

    if (!current.account || !current.token) {
      return null;
    }

    const saved = JSON.parse(
      sessionStorage.getItem(KEY) || "null"
    );

    if (
      !saved ||
      saved.account !== current.account ||
      typeof saved.userId !== "string" ||
      !saved.deviceId ||
      !saved.accessToken ||
      !saved.fingerprint
    ) {
      return null;
    }

    return {
      account: saved.account,

      deviceId: saved.deviceId,

      userId: saved.userId,
    };
  } catch {
    return null;
  }
}

// OPEN MATRIX DEVICE SAFELY

async function startOpen(password, resume) {
  if (closing) {
    throw Error("Matrix session is closing");
  }

  if (pendingOpen) {
    throw Error("Matrix connection already running");
  }

  const operation = manager.open(
    password,
    resume
  );

  pendingOpen = operation;

  try {
    return await operation;
  } finally {
    if (pendingOpen === operation) {
      pendingOpen = null;
    }
  }
}

// MANUAL LOGIN OR MANUAL RESUME

async function open(password, resume = false) {
  if (closing || pendingOpen) {
    throw Error(
      "Wait for the current Matrix operation"
    );
  }

  automaticPaused = false;

  return startOpen(password, resume);
}

// AUTOMATIC SESSION RESUME

export async function resumeSavedMatrixSession() {
  if (closing || automaticPaused) {
    return null;
  }

  try {
    manager.client();

    return manager.info();
  } catch {
    // No active session for the current user.
  }

  if (pendingOpen) {
    return pendingOpen;
  }

  const saved = savedSession();

  if (!saved) {
    return null;
  }

  const attemptKey = JSON.stringify([
    saved.account,
    saved.userId,
    saved.deviceId,
  ]);

  // Do not repeatedly resume a failed session.
  if (attemptedSessions.has(attemptKey)) {
    return null;
  }

  attemptedSessions.add(attemptKey);

  // Existing manager verifies account,
  // access token and device fingerprint.

  return startOpen("", true);
}

// CLOSE OR REVOKE MATRIX SESSION

async function close() {
  automaticPaused = true;
  // Outside the pilot do not contact localhost or delete saved keys.
  if (!pilotAllowed()) return;

  if (closeTask) {
    return closeTask;
  }

  closing = true;

  const operation = (async () => {
    if (pendingOpen) {
      try {
        await pendingOpen;
      } catch {
        // Continue explicit session revocation.
      }
    }

    await manager.close();
  })();

  closeTask = operation;

  try {
    await operation;
  } finally {
    closing = false;
    closeTask = null;
  }
}

// SECURE CLIENT ACCESS

function client() {
  if (closing) {
    throw Error("Matrix session is closing");
  }

  return manager.client();
}

function info() {
  if (closing) {
    return null;
  }

  try {
    manager.client();

    return manager.info();
  } catch {
    return null;
  }
}

// PRESERVE EXISTING EXPORTS

export const matrixManager = {
  ...manager,

  open,

  close,

  client,

  info,
};

export const closeMatrixSession = () =>
  matrixManager.close();
