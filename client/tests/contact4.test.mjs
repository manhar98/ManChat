import test from "node:test";
import assert from "node:assert/strict";
import {contactText,readContact} from "../src/utils/contact4.mjs";
test("Gujarati contact and international number",()=>{
 assert.deepEqual(readContact(contactText(" મનન ","+91 (12345) 67890")),{name:"મનન",phone:"+911234567890"});
});
test("preserve leading zeros",()=>assert.equal(readContact(contactText("A","0123456789")).phone,"0123456789"));
test("invalid telephone numbers",()=>{
 for(const n of ["123","1234567890123456","tel:123456789","*1234567#","12345+678","12345678\n",null])assert.equal(contactText("A",n),"");
});
test("invalid names",()=>{
 for(const n of ["  ","x\ny","x•y","x".repeat(81),"x\u202e"])assert.equal(contactText(n,"123456789"),"");
});
test("ordinary messages and malformed cards remain plain",()=>{
 for(const n of ["https://example.org","👤 A • javascript:alert(1)","👤 A • 12345678 • 23",null])assert.equal(readContact(n),null);
});
