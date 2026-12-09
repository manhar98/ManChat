"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process");
const imp =
  "const { queueMissedCallNotification, queueGroupMissed } = require('../services/missedCallNotification');";
const specs = [
  [
    "callSignaling.js",
    "    if (result.matchedCount !== 1) console.warn('Call record no longer active:', c.id);",
    "    if (result.matchedCount === 1 && old === 'ringing' && status === 'missed') queueMissedCallNotification({callId:c.id,sender:c.callerId,recipient:c.receiverId,isMissed:()=>c.status==='missed'});",
  ],
  ...["groupCallSignaling.js", "groupVideoCallSignaling.js"].map((name) => [
    name,
    "  if(result.matchedCount!==1) throw new Error('Group call record is no longer active');",
    "  queueGroupMissed(c);",
  ]),
];
function patch(source, anchor, hook) {
  const normalized = source.replace(/\r\n/g, "\n");
  if (normalized.includes(imp) && normalized.includes(hook)) return source;
  if (
    normalized.includes("missedCallNotification") ||
    normalized.includes("queueGroupMissed")
  )
    throw Error("Partial Step 9 integration");
  if (normalized.split(anchor).length !== 2)
    throw Error("Expected anchor not found exactly once");
  const next = normalized
    .replace(anchor, anchor + "\n" + hook)
    .replace(/^(\s*['"]use strict['"];[^\S\r\n]*\n)?/, (m) => m + imp + "\n");
  return source.includes("\r\n") ? next.replace(/\n/g, "\r\n") : next;
}
function install(base = path.resolve(__dirname, "../socket")) {
  const changes = specs
    .map(([name, a, h]) => {
      const file = path.join(base, name),
        old = fs.readFileSync(file, "utf8");
      return { file, old, next: patch(old, a, h) };
    })
    .filter((x) => x.old !== x.next);
  for (const x of changes) {
    if (fs.existsSync(x.file + ".step9.bak"))
      throw Error("Backup already exists: " + x.file);
    execFileSync(process.execPath, ["--check", "-"], { input: x.next });
  }
  for (const x of changes)
    fs.writeFileSync(x.file + ".step9.bak", x.old, { flag: "wx" });
  try {
    for (const x of changes) fs.writeFileSync(x.file, x.next);
  } catch (e) {
    for (const x of changes) fs.writeFileSync(x.file, x.old);
    throw e;
  }
  console.log("Missed notification hooks installed (or already present).");
}
if (require.main === module) {
  try {
    install();
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
module.exports = { patch, specs, install };
