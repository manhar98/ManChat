import assert from "node:assert/strict";
import test from "node:test";
import { splitMessageLinks, safeHref, MANCHAT_PUBLIC_URL, INVITE_TEXT } from "../src/utils/manchatLinks.mjs";

const cases = [
  ["Visit https://example.com/test.", ["https://example.com/test"]],
  ["www.example.com and http://example.org", ["https://www.example.com/","http://example.org/"]],
  ["ગુજરાતી https://example.com/a?q=1#top", ["https://example.com/a?q=1#top"]],
  ["(https://example.com/a(b)).", ["https://example.com/a(b)"]],
  ["javascript:alert(1) data:text/html,<h1>hi</h1>", []],
  ["https://user:pass@example.com", []],
  ["https://example.com\\@bad.example", []],
  ["https://example.com\u202ebad", []],
  ["plain text <script>alert(1)</script>", []],
  ["prefixhttps://example.com", []],
  ["https://example.com/a\nwww.example.org.", ["https://example.com/a","https://www.example.org/"]],
  ["", []],
];
for (const [text, expected] of cases) {
  test("plain-text preservation and URL filtering: "+JSON.stringify(text),()=>{
    const pieces=splitMessageLinks(text);
    assert.equal(pieces.map(x=>x.text).join(""),text);
    assert.deepEqual(pieces.filter(x=>x.href).map(x=>x.href),expected);
  });
}
test("explicit unsupported schemes rejected",()=>{
  for(const value of ["javascript:alert(1)","data:text/html,x","file:///etc/passwd","//example.com","https://"]) assert.equal(safeHref(value),null);
});
test("invite uses only public app URL",()=>{
  assert.equal(MANCHAT_PUBLIC_URL,"https://man-chat-hhw2.vercel.app/");
  assert.ok(INVITE_TEXT.includes(MANCHAT_PUBLIC_URL));
});
