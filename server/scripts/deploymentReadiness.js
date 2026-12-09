
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(
  __dirname,
  "../.."
);

const required = [
  ".gitignore",
  ".dockerignore",

  "server/package.json",
  "server/package-lock.json",
  "server/server.js",
  "server/.env.production.example",

  "server/scripts/backupProject.js",
  "server/scripts/finalReleaseGate.js",
  "server/scripts/deploymentReadiness.js",

  "client/package.json",
  "client/package-lock.json",
  "client/.env.production.example",

  "client/src/App.jsx",

  "client/src/components/ActualEncryptedChat.jsx",

  "client/src/components/ActualEncryptedGroup.jsx",

  "client/src/hooks/useAutomaticMatrix.js",

  "client/src/hooks/useMobileChatViewport.js",

  "client/src/styles/mobileChat.css",

  "client/public/manchat-sw.js",

  "release-reports/manchat-final-pilot-report.json",
];

const results = [];

function check(name, passed) {
  results.push({
    name,
    passed: Boolean(passed),
  });

  console.log(
    `${passed ? "PASS" : "FAIL"}  ${name}`
  );
}

function fileExists(relative) {
  try {
    const stat = fs.statSync(
      path.join(ROOT, relative)
    );

    return (
      stat.isFile() &&
      stat.size > 0
    );
  } catch {
    return false;
  }
}

function checkGitIgnore() {
  try {
    const content = fs.readFileSync(
      path.join(ROOT, ".gitignore"),
      "utf8"
    );

    const lines = content
      .split(/\r?\n/)
      .map((line) => line.trim());

    return [
      "node_modules/",
      ".env",
      ".env.*",
      "backups/",
    ].every(
      (rule) => lines.includes(rule)
    );
  } catch {
    return false;
  }
}

function checkPilotReport() {
  try {
    const report = JSON.parse(
      fs.readFileSync(
        path.join(
          ROOT,
          "release-reports",
          "manchat-final-pilot-report.json"
        ),
        "utf8"
      )
    );

    return (
      report.project === "ManChat" &&
      report.step === "8F" &&
      report.mode === "local-pilot" &&
      report.automatedChecks === "PASS" &&
      report.productionRelease === "BLOCKED"
    );
  } catch {
    return false;
  }
}

function main() {
  console.log("");
  console.log(
    "MANCHAT DEPLOYMENT READINESS"
  );

  console.log(
    "============================"
  );

  for (const file of required) {
    check(
      file,
      fileExists(file)
    );
  }

  check(
    "Required Git ignore rules",
    checkGitIgnore()
  );

  check(
    "Existing final pilot report",
    checkPilotReport()
  );

  const passed = results.filter(
    (item) => item.passed
  ).length;

  const failed =
    results.length - passed;

  console.log("");
  console.log("FINAL SUMMARY");
  console.log("-------------");

  console.log(
    "Total checks:",
    results.length
  );

  console.log("Passed:", passed);
  console.log("Failed:", failed);

  console.log("");

  console.log(
    failed === 0
      ? "PROJECT PREPARATION: PASS"
      : "PROJECT PREPARATION: FAIL"
  );

  console.log("");
  console.log(
    "MANUAL BACKUP VERIFICATION REQUIRED"
  );

  console.log(
    "- Verify project backup"
  );

  console.log(
    "- Verify MongoDB backup and restore"
  );

  console.log(
    "- Verify Matrix backup and restore"
  );

  console.log(
    "- Verify encryption recovery"
  );

  console.log(
    "- Verify secrets are not tracked by Git"
  );

  console.log(
    "- Review production environment variables"
  );

  console.log("");
  console.log(
    "PUBLIC DEPLOYMENT: BLOCKED"
  );

  console.log(
    "Production infrastructure and security review required."
  );

  process.exitCode =
    failed === 0 ? 0 : 1;
}

main();
