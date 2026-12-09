const test=require('node:test');
const assert=require('node:assert/strict');
const {payloadFor,allowedEndpoint}=require('../services/webPushService');
const types=['personal_message','group_message','voice_call','video_call','group_voice_call','group_video_call','missed_call','encrypted_message'];
test('all notification categories produce identical generic payload',()=>{
 for(const type of types)assert.deepEqual(JSON.parse(payloadFor(type)),{title:'ManChat',body:'You have a new notification',type:'generic',url:'/'});
});
test('unexpected type rejected',()=>assert.throws(()=>payloadFor('secret message')));
test('unsafe push endpoints rejected',()=>{for(const x of ['http://fcm.googleapis.com/a','https://evil.test/a','https://fcm.googleapis.com.evil.test/a','https://user@fcm.googleapis.com/a'])assert.equal(allowedEndpoint(x),false);});
test('known HTTPS provider retained',()=>assert.equal(allowedEndpoint('https://fcm.googleapis.com/fcm/send/test'),true));
