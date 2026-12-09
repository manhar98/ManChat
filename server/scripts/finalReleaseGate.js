
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "../..");

// REQUIRED FINAL INTEGRATION FILES

const REQUIRED_FILES = [
  "server/scripts/releaseGate.js",
  "server/scripts/checkProductionConfig.js",

  "server/middleware/legacyReadOnly.js",
  "server/services/matrixAdminService.js",
  "server/services/matrixProvisionService.js",
  "server/services/matrixSessionService.js",
  "server/services/matrixRoomService.js",
  "server/services/matrixGroupRotation.js",
  "server/services/matrixPushGateway.js",

  "client/src/components/Profile.jsx",
  "client/src/components/GroupChat.jsx",

  "client/src/components/ActualEncryptedChat.jsx",
  "client/src/components/ActualEncryptedChat.css",

  "client/src/components/ActualEncryptedGroup.jsx",
  "client/src/components/ActualEncryptedGroup.css",

  "client/src/components/EncryptedMediaPanel.jsx",
  "client/src/components/EncryptedFeaturesPanel.jsx",
  "client/src/components/MatrixRecoveryPanel.jsx",

  "client/src/matrix/cryptoClient.js",
  "client/src/matrix/productionCrypto.mjs",
  "client/src/matrix/actualPersonal.mjs",
  "client/src/matrix/actualGroup.mjs",
  "client/src/matrix/actualRecovery.mjs",
  "client/src/matrix/roomMapping.mjs",
  "client/src/matrix/historyScheduler.mjs",

  "client/src/hooks/useAutomaticMatrix.js",
  "client/src/hooks/useMobileChatViewport.js",

  "client/src/styles/mobileChat.css",

  "client/public/manchat-sw.js",

  "client/package.json",
  "client/package-lock.json",

  "server/package.json",
  "server/package-lock.json",
];

// CHECK REQUIRED FILES

function checkRequiredFiles(
  root,
  files = REQUIRED_FILES
) {
  return files.map((file) => {
    let passed = false;

    try {
      const stat = fs.statSync(
        path.join(root, file)
      );

      passed =
        stat.isFile() && stat.size > 0;
    } catch {
      passed = false;
    }

    return {
      file,
      passed,
    };
  });
}

// VALIDATE RELEASE GATE RESULT

function evaluateGate(result) {
  if (
    !result ||
    result.error ||
    result.signal ||
    result.status !== 0
  ) {
    return false;
  }

  const output = String(
    result.stdout || ""
  );

  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim());

  const hasFailure = lines.some(
    (line) =>
      /^FAIL(?:\s|$)/.test(line) ||
      line === "Automated checks: FAIL"
  );

  const hasSuccess = lines.includes(
    "Automated checks: PASS"
  );

  return hasSuccess && !hasFailure;
}

// VALIDATE PACKAGE OVERRIDE

function checkClientOverride(root) {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(
        path.join(
          root,
          "client/package.json"
        ),
        "utf8"
      )
    );

    return (
      pkg.overrides?.["engine.io-client"]?.ws
        === "8.23.0"
    );
  } catch {
    return false;
  }
}

// RUN EXISTING RELEASE GATE

function runPilotGate(root) {
  const script = path.join(
    root,
    "server/scripts/releaseGate.js"
  );

  return spawnSync(
    process.execPath,
    [script, "pilot"],
    {
      cwd: root,

      encoding: "utf8",

      shell: false,

      windowsHide: true,

      timeout: 15 * 60 * 1000,

      maxBuffer: 16 * 1024 * 1024,
    }
  );
}

// CREATE SAFE SUMMARY REPORT

function writeReport(root, report) {
  const directory = path.join(
    root,
    "release-reports"
  );

  fs.mkdirSync(directory, {
    recursive: true,
  });

  const file = path.join(
    directory,
    "manchat-final-pilot-report.json"
  );

  fs.writeFileSync(
    file,
    JSON.stringify(report, null, 2),
    "utf8"
  );

  return file;
}

// FINAL RELEASE GATE

function main() {
  console.log("");
  console.log(
    "========================================"
  );
  console.log(
    " MANCHAT FINAL RELEASE GATE - STEP 8F"
  );
  console.log(
    "========================================"
  );

  console.log("");
  console.log("1. REQUIRED FILE CHECK");
  console.log("");

  const files = checkRequiredFiles(ROOT);

  for (const item of files) {
    console.log(
      `${item.passed ? "PASS" : "FAIL"}  ${item.file}`
    );
  }

  const missing = files.filter(
    (item) => !item.passed
  );

  console.log("");
  console.log("2. DEPENDENCY CONFIGURATION");
  console.log("");

  const overridePassed =
    checkClientOverride(ROOT);

  console.log(
    overridePassed
      ? "PASS  Expected ws override configured"
      : "FAIL  Expected ws override missing or changed"
  );

  console.log("");
  console.log("3. COMPLETE AUTOMATED TESTING");
  console.log("");

  let gatePassed = false;

  if (missing.length === 0) {
    const result = runPilotGate(ROOT);

    const output = String(
      result.stdout || ""
    );

    // Display summary lines only.
    // Do not include raw error logs in the report.

    const summaries = output
      .split(/\r?\n/)
      .filter((line) =>
        /^(PASS|FAIL|SKIPPED|Automated checks:|Production release:)/.test(
          line.trim()
        )
      );

    for (const line of summaries) {
      console.log(line);
    }

    gatePassed = evaluateGate(result);

    if (result.error) {
      console.log(
        "FAIL  Release gate execution failed or timed out"
      );
    }

    if (result.signal) {
      console.log(
        "FAIL  Release gate was interrupted"
      );
    }
  } else {
    console.log(
      "SKIPPED  Required project files missing"
    );
  }

  const automatedPassed =
    missing.length === 0 &&
    overridePassed &&
    gatePassed;

  const report = {
    project: "ManChat",

    milestone: "Production E2EE Hardening",

    step: "8F",

    generatedAt: new Date().toISOString(),

    mode: "local-pilot",

    requiredFiles: {
      total: files.length,
      passed: files.length - missing.length,
      failed: missing.length,
      missing: missing.map(
        (item) => item.file
      ),
    },

    dependencyOverrideCheck:
      overridePassed ? "PASS" : "FAIL",

    existingReleaseGate:
      gatePassed ? "PASS" : "FAIL",

    automatedChecks:
      automatedPassed ? "PASS" : "FAIL",

    productionRelease: "BLOCKED",

    manualVerificationRequired: [
      "Live authentication and authorization",
      "Matrix device trust and encryption",
      "Removed group member isolation",
      "Cross-device recovery and backup completeness",
      "Production HTTPS and reverse proxy",
      "CORS and CSP validation",
      "Database permissions and backups",
      "Multi-user background push integration",
      "Mobile HTTPS and real-device testing",
      "Voice and video call security",
      "Legacy plaintext retention review",
      "Production load and performance testing",
      "Independent security review",
      "Documented production release approval",
    ],
  };

  console.log("");
  console.log("4. FINAL REPORT");
  console.log("");

  const reportPath = writeReport(
    ROOT,
    report
  );

  console.log(
    "Required files:",
    files.length
  );

  console.log(
    "Files passed:",
    files.length - missing.length
  );

  console.log(
    "Files failed:",
    missing.length
  );

  console.log(
    "Automated checks:",
    report.automatedChecks
  );

  console.log(
    "Production release: BLOCKED"
  );

  console.log(
    "Manual production verification required"
  );

  console.log(
    "Report saved:",
    reportPath
  );

  console.log("");

  if (automatedPassed) {
    console.log(
      "LOCAL PILOT RELEASE GATE: PASS"
    );
  } else {
    console.log(
      "LOCAL PILOT RELEASE GATE: FAIL"
    );
  }

  process.exitCode =
    automatedPassed ? 0 : 1;
}

module.exports = {
  REQUIRED_FILES,
  checkRequiredFiles,
  checkClientOverride,
  evaluateGate,
  writeReport,
};

if (require.main === module) {
  try {
    main();
  } catch {
    console.error(
      "Final release gate could not complete."
    );

    process.exitCode = 1;
  }
}
