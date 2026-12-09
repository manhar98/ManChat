import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(
  new URL("../src/utils/pushDiagnostics.js", import.meta.url),
  "utf8",
);
const { inspectPush, checkPush } = await import(
  "data:text/javascript;base64," + Buffer.from(source).toString("base64")
);
test("unsupported context returns safe status", async () => {
  globalThis.isSecureContext = false;
  assert.equal((await inspectPush()).secure, false);
});
test("missing login rejects before network", async () => {
  await assert.rejects(checkPush(""), /log in/);
});
