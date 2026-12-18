import assert from "node:assert/strict";
import test from "node:test";
import {attachmentFiles,plannedAttachments} from "../src/utils/advancedAttachmentOptions.mjs";
test("file actions preserve document, photo, video and camera inputs",()=>{
 assert.deepEqual(attachmentFiles.map(x=>x.id),["document","media","camera","audio"]);
 assert.equal(attachmentFiles[0].accept,".pdf,.docx,.xlsx");
 assert.match(attachmentFiles[1].accept,/image\/jpeg/);
 assert.match(attachmentFiles[1].accept,/video\/mp4/);
 assert.match(attachmentFiles[1].accept,/video\/webm/);
 assert.equal(attachmentFiles[2].capture,"environment");
});
test("not-yet-supported actions never expose a file picker",()=>{
 assert.deepEqual(plannedAttachments.map(x=>x.id),[]);
 assert.ok(plannedAttachments.every(x=>!x.accept&&!x.capture));
});
test("all option ids are distinct",()=>{
 const ids=[...attachmentFiles,...plannedAttachments].map(x=>x.id);
 assert.equal(new Set(ids).size,ids.length);
});
