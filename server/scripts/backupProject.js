
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const ROOT = path.resolve(__dirname, "../..");

const EXCLUDED = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".vite",
  "coverage",
  "backups",
  "backup",
  "logs",
  "tmp",
  "temp",
]);

function timestamp() {
  return new Date()
    .toISOString()
    .replace(/[:.]/g, "-");
}

function copyDirectory(source, target, stats) {
  fs.mkdirSync(target, {
    recursive: true,
    mode: 0o700,
  });

  const entries = fs.readdirSync(source, {
    withFileTypes: true,
  });

  for (const entry of entries) {
    if (EXCLUDED.has(entry.name)) {
      continue;
    }

    if (entry.name.endsWith(".log")) {
      continue;
    }

    const from = path.join(
      source,
      entry.name
    );

    const to = path.join(
      target,
      entry.name
    );

    if (entry.isSymbolicLink()) {
      stats.skipped++;
      continue;
    }

    if (entry.isDirectory()) {
      copyDirectory(from, to, stats);
      continue;
    }

    if (entry.isFile()) {
      fs.copyFileSync(from, to);

      stats.files++;
      stats.bytes += fs.statSync(to).size;
    }
  }
}

function verifyFiles(backup) {
  const required = [
    "server/package.json",
    "server/package-lock.json",
    "server/server.js",
    "client/package.json",
    "client/package-lock.json",
    "client/src/App.jsx",
  ];

  const missing = required.filter(
    (file) =>
      !fs.existsSync(
        path.join(backup, file)
      )
  );

  if (missing.length > 0) {
    throw Error(
      "Missing backup files: " +
        missing.join(", ")
    );
  }
}

function main() {
  console.log("");
  console.log(
    "MANCHAT PROJECT BACKUP"
  );
  console.log("======================");

  const backupRoot = path.resolve(
    process.env.MANCHAT_BACKUP_DIR ||
      path.join(
        os.homedir(),
        "ManChat-Private-Backups"
      )
  );

  const relative = path.relative(
    ROOT,
    backupRoot
  );

  if (
    relative === "" ||
    (
      !relative.startsWith("..") &&
      !path.isAbsolute(relative)
    )
  ) {
    throw Error(
      "Backup folder must be outside the project"
    );
  }

  const destination = path.join(
    backupRoot,
    `ManChat-${timestamp()}`
  );

  fs.mkdirSync(backupRoot, {
    recursive: true,
    mode: 0o700,
  });

  fs.mkdirSync(destination, {
    recursive: false,
    mode: 0o700,
  });

  const stats = {
    files: 0,
    bytes: 0,
    skipped: 0,
  };

  console.log("Copying project files...");

  copyDirectory(
    ROOT,
    destination,
    stats
  );

  verifyFiles(destination);

  const report = {
    project: "ManChat",
    createdAt: new Date().toISOString(),

    filesCopied: stats.files,
    bytesCopied: stats.bytes,
    skippedSymlinks: stats.skipped,

    sourceBackup: "PASS",

    mongoBackup: "PENDING",
    matrixBackup: "PENDING",
    recoveryVerification: "PENDING",

    containsPrivateConfiguration: true,

    restoreTest: "PENDING",
  };

  fs.writeFileSync(
    path.join(
      destination,
      "backup-report.json"
    ),
    JSON.stringify(report, null, 2),
    {
      encoding: "utf8",
      mode: 0o600,
    }
  );

  console.log("");
  console.log(
    "Files copied:",
    stats.files
  );

  console.log(
    "Backup size:",
    (
      stats.bytes /
      (1024 * 1024)
    ).toFixed(2),
    "MB"
  );

  console.log(
    "Backup folder:",
    destination
  );

  console.log("");
  console.log(
    "PROJECT SOURCE BACKUP: PASS"
  );

  console.log(
    "Keep this backup private. It may contain secrets."
  );

  console.log(
    "Database and Matrix backups are separate."
  );
}

try {
  main();
} catch (error) {
  console.error(
    "BACKUP FAILED:",
    error.message
  );

  process.exitCode = 1;
}
