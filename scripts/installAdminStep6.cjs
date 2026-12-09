const fs = require("node:fs"),
  path = require("node:path");
function integrate(root) {
  const specs = [
    [
      "server/server.js",
      'app.use("/api/admin", require("./routes/adminRoutes"));',
      'app.use("/api/reports", require("./routes/reportRoutes"));',
    ],
    [
      "client/src/components/PushNotificationSettings.jsx",
      "<InstallManChat />",
      '<ReportAccount key={"report-"+accountId} accountId={accountId} />',
    ],
  ];
  const changes = specs.map(([rel, anchor, marker], i) => {
    const file = path.join(root, rel),
      old = fs.readFileSync(file, "utf8"),
      imp = 'import ReportAccount from "./ReportAccount.jsx";';
    const count = (s) => old.split(s).length - 1;
    if (
      count(anchor) !== 1 ||
      count(marker) > 1 ||
      (i === 1 && count(imp) !== count(marker))
    )
      throw Error("Unexpected structure: " + rel);
    const next = count(marker)
      ? old
      : i === 0
        ? old.replace(anchor, anchor + "\n" + marker)
        : imp + "\n" + old.replace(anchor, marker + anchor);
    if (next !== old && fs.existsSync(file + ".admin6.bak"))
      throw Error("Backup exists: " + rel);
    return { file, old, next };
  });
  for (const c of changes)
    if (c.next !== c.old)
      fs.writeFileSync(c.file + ".admin6.bak", c.old, { flag: "wx" });
  for (const c of changes)
    if (c.next !== c.old) fs.writeFileSync(c.file, c.next);
}
module.exports = { integrate };
if (require.main === module) {
  try {
    integrate(path.resolve(__dirname, ".."));
    console.log("Admin Step 6 installed.");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
