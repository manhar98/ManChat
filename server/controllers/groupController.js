const { queueGroupNotification } = require('../services/groupMessageNotification');
const fetchCloudinaryMedia = require('../utils/fetchCloudinaryMedia');
const mongoose = require('mongoose');
const Group = require('../models/Group');
const User = require('../models/User');
const GroupMessage = require('../models/GroupMessage');
const cloudinary = require('../config/cloudinary');
const uploadMedia = require('../utils/uploadMedia');

const MAX_GROUP_MEMBERS = 256;
const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
const validId = id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
const oid = id => new mongoose.Types.ObjectId(String(id));
const same = (a,b) => String(a) === String(b);
const fail = (statusCode,message) => { throw Object.assign(new Error(message), {statusCode}); };
const wrap = fn => async (req,res) => {
  try { return await fn(req,res); }
  catch (error) {
    console.error('Group API Error:', error);
    const status = [400,403,404,409,413].includes(error.statusCode) ? error.statusCode : 500;
    return res.status(status).json({success:false,message:status===500?'Group operation failed':error.message});
  }
};
const ok = (res,data,message,status=200) => res.status(status).json({success:true,...(message?{message}:{}),data});
function groupIdOf(req) {
  if (!validId(req.params.groupId)) fail(400,'Invalid group ID');
  return oid(req.params.groupId);
}
const memberFilter = (groupId,userId) => ({_id:groupId,isActive:true,'members.user':userId});
const adminMatch = userId => ({members:{$elemMatch:{user:userId,role:'admin'}}});
const permissionFilter = (groupId,userId,setting) => ({...memberFilter(groupId,userId),$or:[{[`settings.${setting}`]:false},adminMatch(userId)]});
async function requireGroup(filter) {
  const group = await Group.findOne(filter).lean();
  if (!group) fail(404,'Group not found or access denied');
  return group;
}
function memberOf(group,userId) { return group.members.find(m=>same(m.user,userId)); }
function notify(req,group,event,payload, eligible=()=>true) {
  try {
    const io=req.app.get('io');
    if (io) for (const m of group.members) if (eligible(m)) io.to(String(m.user)).emit(event,payload);
  } catch(error) { console.error('Group notification error:',error); }
}
function notifyUser(req,userId,event,payload) {
  try { req.app.get('io')?.to(String(userId)).emit(event,payload); }
  catch(error) { console.error('Group notification error:',error); }
}
function publicGroup(group) {
  const obj=group.toObject?group.toObject():{...group};
  delete obj.groupPhotoPublicId; delete obj.groupPhotoFormat;
  return obj;
}
function memberIdsOf(ids) {
  if (!Array.isArray(ids)||ids.length>MAX_GROUP_MEMBERS||ids.some(id=>!validId(id))) fail(400,'Invalid group members');
  return [...new Set(ids.map(id=>id.toLowerCase()))].map(oid);
}
async function checkUsers(ids,userId) {
  const users=await User.find({_id:{$in:ids},isBlocked:{$ne:true},isPhoneVerified:true}).select('_id').lean();
  if(users.length!==ids.length) fail(400,'One or more selected users are unavailable');
  const blocked=await User.exists({$or:[{_id:userId,'blockedUsers.user':{$in:ids}},{_id:{$in:ids},'blockedUsers.user':userId}]});
  if(blocked) fail(403,'One or more contacts cannot be added');
}

// 1. CREATE GROUP / LIST / INFO
const createGroup=wrap(async(req,res)=>{
  const {name,description='',memberIds=[]}=req.body||{};
  const userId=oid(req.user._id);
  if(typeof name!=='string'||!name.trim()||name.trim().length>100) fail(400,'Enter a valid group name');
  if(typeof description!=='string'||description.trim().length>500) fail(400,'Invalid group description');
  const ids=memberIdsOf(memberIds).filter(id=>!same(id,userId));
  if(!ids.length) fail(400,'Select at least one group member');
  if(ids.length+1>MAX_GROUP_MEMBERS) fail(400,'Maximum 256 members allowed');
  await checkUsers(ids,userId);
  const now=new Date();
  const group=await Group.create({name:name.trim(),description:description.trim(),createdBy:userId,members:[{user:userId,role:'admin',joinedAt:now},...ids.map(user=>({user,role:'member',joinedAt:now}))],settings:{onlyAdminsCanSend:false,onlyAdminsCanEdit:true,onlyAdminsCanAddMembers:true},isActive:true});
  notify(req,group,'group_created',{groupId:group._id,name:group.name});
  return ok(res,publicGroup(group),'Group created successfully',201);
});
const getMyGroups=wrap(async(req,res)=>{
  const groups=await Group.find({isActive:true,'members.user':req.user._id}).sort({updatedAt:-1}).lean();
  return res.json({success:true,count:groups.length,data:groups.map(publicGroup)});
});
const getGroupInfo=wrap(async(req,res)=>{
  const group=await Group.findOne(memberFilter(groupIdOf(req),req.user._id)).populate('createdBy','_id name').populate('members.user','_id name').lean();
  if(!group) fail(404,'Group not found or access denied');
  return ok(res,publicGroup(group));
});

// 2. ADD / REMOVE MEMBERS
const addGroupMembers=wrap(async(req,res)=>{
  const groupId=groupIdOf(req), userId=oid(req.user._id);
  const filter=permissionFilter(groupId,userId,'onlyAdminsCanAddMembers');
  const group=await requireGroup(filter);
  const ids=memberIdsOf(req.body?.memberIds).filter(id=>!memberOf(group,id));
  if(!ids.length) fail(400,'Select users who are not already members');
  if(group.members.length+ids.length>MAX_GROUP_MEMBERS) fail(400,'Maximum 256 members allowed');
  await checkUsers(ids,userId);
  const updated=await Group.findOneAndUpdate({ ...filter,$and:[{'members.user':{$nin:ids}}],$expr:{$lte:[{$add:[{$size:'$members'},ids.length]},MAX_GROUP_MEMBERS]} },{$push:{members:{$each:ids.map(user=>({user,role:'member',joinedAt:new Date()}))}}},{returnDocument:'after',runValidators:true}).lean();
  if(!updated) fail(409,'Group changed. Please refresh and try again');
  notify(req,updated,'group_members_updated',{groupId,action:'added',memberIds:ids});
  for(const id of ids) notifyUser(req,id,'group_created',{groupId,name:updated.name});
  return ok(res,publicGroup(updated),'Members added successfully');
});
const removeGroupMember=wrap(async(req,res)=>{
  const groupId=groupIdOf(req),userId=oid(req.user._id);
  if(!validId(req.params.userId)) fail(400,'Invalid user ID');
  const target=oid(req.params.userId);
  if(same(userId,target)) fail(400,'Use leave group to remove yourself');
  const group=await requireGroup({...memberFilter(groupId,userId),...adminMatch(userId)});
  const member=memberOf(group,target);
  if(!member) fail(404,'Member not found');
  if(same(group.createdBy,target)||member.role==='admin') fail(403,'Group creator or admin cannot be removed');
  const updated=await Group.findOneAndUpdate({_id:groupId,isActive:true,createdBy:{$ne:target},$and:[adminMatch(userId),{members:{$elemMatch:{user:target,role:'member'}}}]},{$pull:{members:{user:target}}},{returnDocument:'after',runValidators:true}).lean();
  if(!updated) fail(409,'Group membership changed');
  notify(req,updated,'group_members_updated',{groupId,action:'removed',userId:target});
  notifyUser(req,target,'group_removed',{groupId,name:updated.name});
  return ok(res,publicGroup(updated),'Member removed successfully');
});

// 3. ADMIN ROLES / SETTINGS
const updateMemberRole=wrap(async(req,res)=>{
  const groupId=groupIdOf(req),userId=oid(req.user._id),role=req.body?.role;
  if(!validId(req.params.userId)||!['admin','member'].includes(role)) fail(400,'Invalid user ID or member role');
  const target=oid(req.params.userId);
  if(same(userId,target)) fail(400,'You cannot change your own role');
  const group=await requireGroup({...memberFilter(groupId,userId),...adminMatch(userId)});
  if(same(group.createdBy,target)) fail(403,'Group creator role cannot be changed');
  if(!memberOf(group,target)) fail(404,'Group member not found');
  const updated=await Group.findOneAndUpdate({_id:groupId,isActive:true,createdBy:{$ne:target},...adminMatch(userId),'members.user':target},{$set:{'members.$[target].role':role}},{arrayFilters:[{'target.user':target}],returnDocument:'after',runValidators:true}).lean();
  if(!updated) fail(409,'Group changed. Please try again');
  notify(req,updated,'group_role_updated',{groupId,userId:target,role});
  return ok(res,publicGroup(updated),role==='admin'?'Member is now a group admin':'Admin role removed successfully');
});
const updateGroupSettings=wrap(async(req,res)=>{
  const groupId=groupIdOf(req),userId=oid(req.user._id);
  const allowed=['onlyAdminsCanSend','onlyAdminsCanEdit','onlyAdminsCanAddMembers'];
  const body=req.body||{},updates={};
  for(const [key,value] of Object.entries(body)){
    if(!allowed.includes(key)||typeof value!=='boolean') fail(400,'Invalid group settings');
    updates[`settings.${key}`]=value;
  }
  if(!Object.keys(updates).length) fail(400,'No settings provided');
  const updated=await Group.findOneAndUpdate({_id:groupId,isActive:true,...adminMatch(userId)},{$set:updates},{returnDocument:'after',runValidators:true}).lean();
  if(!updated) fail(403,'Group not found or admin access denied');
  notify(req,updated,'group_settings_updated',{groupId,settings:updated.settings});
  return ok(res,publicGroup(updated),'Group settings updated successfully');
});

// UPDATE GROUP NAME AND DESCRIPTION (permission checked in the write)
const updateGroupInfo=wrap(async(req,res)=>{
  const groupId=groupIdOf(req),userId=oid(req.user._id);
  const body=req.body;
  if(!body||typeof body!=="object"||Array.isArray(body)) fail(400,"Invalid group information");
  const updates={};
  for(const [key,value] of Object.entries(body)){
    if(!["name","description"].includes(key)||typeof value!=="string") fail(400,"Invalid group information");
    const text=value.trim();
    if(key==="name"&&(!text||text.length>100)) fail(400,"Enter a valid group name");
    if(key==="description"&&text.length>500) fail(400,"Description must be at most 500 characters");
    updates[key]=text;
  }
  if(!Object.keys(updates).length) fail(400,"No changes provided");
  const updated=await Group.findOneAndUpdate(permissionFilter(groupId,userId,"onlyAdminsCanEdit"),{$set:updates},{returnDocument:"after",runValidators:true}).lean();
  if(!updated) fail(403,"Group edit permission denied");
  notify(req,updated,"group_info_updated",{groupId,name:updated.name,description:updated.description});
  return ok(res,publicGroup(updated),"Group information updated successfully");
});

// 4. AUTHENTICATED CLOUDINARY ASSETS
async function destroyAsset(attachment){
  if(!attachment?.publicId) return;
  try { await cloudinary.uploader.destroy(attachment.publicId,{resource_type:attachment.resourceType||'image',type:'authenticated',invalidate:true}); }
  catch(error){ console.error('Group asset cleanup error:',error.message); }
}
// Reuse the existing personal chat uploader contract.
async function uploadGroupAsset(file){
  if(!file?.buffer?.length) fail(400,'Please select a file');
  const uploader=typeof uploadMedia==='function'?uploadMedia:uploadMedia.uploadMedia;
  if(typeof uploader!=='function') throw new Error('Invalid uploadMedia export');
  const result=await uploader(file);
  if(!result?.attachment?.publicId) throw new Error('Invalid uploadMedia result: expected {messageType, attachment, duration}');
  return result;
}
async function fetchAsset(attachment,previewSize=0){
  const response=await fetchCloudinaryMedia(attachment,previewSize);
  if(!response.ok) throw new Error(`Cloudinary error ${response.status}`);
  const declared=Number(response.headers.get('content-length'));
  const max=12*1024*1024;
  if(declared>max) fail(413,'Media exceeds download limit');
  const chunks=[];let size=0;
  for await(const chunk of response.body){size+=chunk.byteLength;if(size>max) fail(413,'Media exceeds download limit');chunks.push(Buffer.from(chunk));}
  return {buffer:Buffer.concat(chunks),mime:response.headers.get('content-type')?.split(';')[0]};
}
function mediaHeaders(res){res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');}
const uploadGroupPhoto=wrap(async(req,res)=>{
  const groupId=groupIdOf(req),userId=oid(req.user._id);
  const filter=permissionFilter(groupId,userId,'onlyAdminsCanEdit');
  await requireGroup(filter);
  if(!req.file?.buffer?.length) fail(400,'Please select a group photo');
  if(req.file.size>MAX_PHOTO_SIZE) fail(413,'Maximum photo size is 5 MB');
  const {fileTypeFromBuffer}=await import('file-type');
  const detected=await fileTypeFromBuffer(req.file.buffer);
  if(!detected||!['jpg','png','webp','gif'].includes(detected.ext)) fail(400,'Only image files are allowed');
  let uploaded,saved=false;
  try{
    uploaded=await uploadGroupAsset(req.file);
    if(uploaded.messageType!=='image'||uploaded.attachment.resourceType!=='image') fail(400,'Only image files are allowed');
    const groupPhoto=`/api/groups/${groupId}/photo?v=${Date.now()}`;
    const old=await Group.findOneAndUpdate(filter,{$set:{groupPhoto,groupPhotoPublicId:uploaded.attachment.publicId,groupPhotoFormat:uploaded.attachment.format||''}},{returnDocument:'before',runValidators:true}).lean();
    if(!old) fail(403,'Group edit permission denied');
    saved=true;
    await destroyAsset({publicId:old.groupPhotoPublicId,resourceType:'image'});
    const latest=await Group.findOne({_id:groupId,isActive:true}).lean();
    if(latest) notify(req,latest,'group_photo_updated',{groupId,groupPhoto:latest.groupPhoto});
    return ok(res,{groupId,groupPhoto},'Group photo updated successfully');
  } finally { if(uploaded&&!saved) await destroyAsset(uploaded.attachment); }
});
const getGroupPhoto=wrap(async(req,res)=>{
  const groupId=groupIdOf(req),userId=oid(req.user._id);
  const filter=memberFilter(groupId,userId),group=await requireGroup(filter);
  if(!group.groupPhotoPublicId) fail(404,'Group photo not found');
  const {buffer,mime}=await fetchAsset({publicId:group.groupPhotoPublicId,resourceType:'image',format:group.groupPhotoFormat},req.query.preview==='1'?160:0);
  if(!['image/jpeg','image/png','image/webp','image/gif'].includes(mime)) fail(400,'Invalid photo content');
  if(!await Group.exists({...filter,groupPhotoPublicId:group.groupPhotoPublicId})) fail(404,'Group photo not found or access denied');
  mediaHeaders(res);res.setHeader('Content-Type',mime);return res.send(buffer);
});
const deleteGroupPhoto=wrap(async(req,res)=>{
  const groupId=groupIdOf(req),userId=oid(req.user._id);
  const old=await Group.findOneAndUpdate(permissionFilter(groupId,userId,'onlyAdminsCanEdit'),{$set:{groupPhoto:'',groupPhotoPublicId:'',groupPhotoFormat:''}},{returnDocument:'before'}).lean();
  if(!old) fail(403,'Group edit permission denied');
  await destroyAsset({publicId:old.groupPhotoPublicId,resourceType:'image'});
  const latest=await Group.findOne({_id:groupId,isActive:true}).lean();
  if(latest) notify(req,latest,'group_photo_updated',{groupId,groupPhoto:latest.groupPhoto});
  return ok(res,{groupId,groupPhoto:''},'Group photo deleted successfully');
});

// 5. GROUP MESSAGES / REPLY / MEDIA
function visibleMessage(message){
  const data=message.toObject?message.toObject():{...message};
  delete data.starredBy;delete data.deletedFor;
  if(data.isDeletedForEveryone){Object.assign(data,{text:'This message was deleted',attachment:null,reactions:[],replyTo:null,isVoiceMessage:false,duration:0});}
  else if(data.attachment){const {publicId,resourceType, ...rest}=data.attachment;data.attachment=rest;}
  return data;
}
async function validateReply(group,userId,replyTo){
  const id=await resolveGroupReplyId(group,userId,replyTo);
  if(id===undefined) fail(400,'Invalid reply message');
  return id;
}
async function publishMessage(req,message){
  try { Promise.resolve(queueGroupNotification(message)).catch(() => console.error("Group notification queue failed")); } catch (error) { console.error("Group notification queue failed"); }
  let data=visibleMessage(message);
  try{
    await message.populate('sender','_id name');data=visibleMessage(message);
    const latest=await Group.findOneAndUpdate({_id:message.group,isActive:true},{$set:{updatedAt:new Date()}},{returnDocument:'after'}).select('_id members').lean();
    if(latest) notify(req,latest,'new_group_message',data,m=>new Date(m.joinedAt)<=new Date(message.createdAt));
  }catch(error){console.error('Group message publish error:',error);}
  return data;
}
const sendGroupMessage=wrap(async(req,res)=>{
  const groupId=groupIdOf(req),userId=oid(req.user._id),text=req.body?.text;
  if(typeof text!=='string'||!text.trim()||text.trim().length>5000) fail(400,'Invalid message text');
  const filter=permissionFilter(groupId,userId,'onlyAdminsCanSend');
  const group=await requireGroup(filter);
  const replyTo=await validateReply(group,userId,req.body?.replyTo);
  if(!await Group.exists(filter)) fail(403,'Group messaging permission denied');
  const message=await GroupMessage.create({group:groupId,sender:userId,text:text.trim(),messageType:'text',replyTo});
  return ok(res,await publishMessage(req,message),'Group message sent successfully',201);
});
const getGroupMessages=wrap(async(req,res)=>{
  const groupId=groupIdOf(req),userId=oid(req.user._id),page=Number(req.query.page||1),limit=50;
  if(!Number.isSafeInteger(page)||page<1||page>1000) fail(400,'Invalid page number');
  const group=await requireGroup(memberFilter(groupId,userId));
  const member=memberOf(group,userId);
  const filter={group:groupId,deletedFor:{$ne:userId},createdAt:{$gte:member.joinedAt}};
  const [messages,total]=await Promise.all([GroupMessage.find(filter).select('-starredBy -deletedFor').populate('sender','_id name').sort({createdAt:-1,_id:-1}).skip((page-1)*limit).limit(limit).lean(),GroupMessage.countDocuments(filter)]);
  if(!await Group.exists({_id:groupId,isActive:true,members:{$elemMatch:{user:userId,joinedAt:member.joinedAt}}})) fail(404,'Group membership changed');
  const data=messages.reverse().map(visibleMessage);
  return res.json({success:true,count:data.length,total,page,totalPages:Math.ceil(total/limit),hasMore:page*limit<total,data});
});
const sendGroupMedia=wrap(async(req,res)=>{
  const groupId=groupIdOf(req),userId=oid(req.user._id);
  const {text='',mode}=req.body||{};
  const expectedKind=req.normalGroupMediaKind;
  if(!['image','video','document','audio'].includes(expectedKind)||mode!==(expectedKind==='audio'?'normal-voice':'normal')) fail(400,'Invalid normal group media request');
  if(typeof text!=='string'||text.trim().length>5000) fail(400,'Invalid caption');
  if(!req.file?.buffer?.length) fail(400,'Please select a file');
  if(req.file.size>10*1024*1024) fail(413,'Maximum file size is 10 MB');
  const isVoice=expectedKind==='audio';
  if(isVoice&&text!=='') fail(400,'Voice messages do not support captions');
  const filter=permissionFilter(groupId,userId,'onlyAdminsCanSend');
  await requireGroup(filter);
  let uploaded,saved=false;
  try{
    uploaded=await uploadGroupAsset(req.file);
    const {messageType,attachment,duration=0}=uploaded;
    if(messageType!==expectedKind) fail(400,'Unexpected attachment type');
    if(isVoice&&messageType!=='audio') fail(400,'Voice message must be an audio file');
    await requireGroup(filter);
    const replyTo=null;
    if(!await Group.exists(filter)) fail(403,'Group messaging permission denied');
    const labels={image:'📷 Photo',video:'🎥 Video',audio:'🎵 Audio',document:'📄 Document'};
    const message=await GroupMessage.create({group:groupId,sender:userId,text:isVoice?'🎙️ Voice message':text.trim()||labels[messageType],messageType,attachment,isVoiceMessage:isVoice,duration:Number.isFinite(duration)&&duration>0?duration:0,replyTo});
    saved=true;
    return ok(res,await publishMessage(req,message),isVoice?'Group voice message sent successfully':'Group media sent successfully',201);
  }finally{if(uploaded&&!saved) await destroyAsset(uploaded.attachment);}
});
const getGroupMedia=wrap(async(req,res)=>{
  const groupId=groupIdOf(req),userId=oid(req.user._id);
  if(!validId(req.params.messageId)) fail(400,'Invalid message ID');
  const group=await requireGroup(memberFilter(groupId,userId)),member=memberOf(group,userId);
  const filter={_id:req.params.messageId,group:groupId,isDeletedForEveryone:{$ne:true},deletedFor:{$ne:userId},createdAt:{$gte:member.joinedAt}};
  const message=await GroupMessage.findOne(filter).lean();
  if(!message?.attachment?.publicId) fail(404,'Media not found or access denied');
  const {buffer}=await fetchAsset(message.attachment);
  if(!await Group.exists({_id:groupId,isActive:true,members:{$elemMatch:{user:userId,joinedAt:member.joinedAt}}})||!await GroupMessage.exists(filter)) fail(404,'Media no longer available');
  const {mimeType,fileName}=message.attachment;
  const allowed=['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/webm','application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
  mediaHeaders(res);
  if(message.messageType==='document') res.attachment(fileName||'document');else res.setHeader('Content-Disposition','inline');
  res.setHeader('Content-Type',allowed.includes(mimeType)?mimeType:'application/octet-stream');
  return res.send(buffer);
});

// 6. GROUP MESSAGE ACTIONS
const GROUP_EDIT_WINDOW = 15 * 60 * 1000;
const GROUP_DELETE_WINDOW = 24 * 60 * 60 * 1000;
const GROUP_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

// null = no reply; undefined = invalid/inaccessible reply.
async function resolveGroupReplyId(group, userId, replyTo) {
  if (replyTo == null || replyTo === "") return null;
  if (typeof replyTo !== "string" || !mongoose.isValidObjectId(replyTo)) {
    return undefined;
  }
  const member = group.members.find(m => String(m.user) === String(userId));
  if (!member) return undefined;
  const target = await GroupMessage.exists({
    _id: replyTo,
    group: group._id,
    createdAt: { $gte: member.joinedAt },
    deletedFor: { $ne: userId },
    isDeletedForEveryone: { $ne: true },
  });
  return target ? target._id : undefined;
}

// Each action requires current membership and access to the message.
function withGroupMessageAction(handler) {
  return async (req, res) => {
    try {
      const { groupId, messageId } = req.params;
      const userId = new mongoose.Types.ObjectId(String(req.user._id));
      if (!mongoose.isValidObjectId(groupId) || !mongoose.isValidObjectId(messageId)) {
        return res.status(400).json({ success: false, message: "Invalid group or message ID" });
      }
      const group = await Group.findOne({
        _id: groupId, isActive: true, "members.user": userId,
      }).lean();
      if (!group) {
        return res.status(404).json({ success: false, message: "Group not found or access denied" });
      }
      const member = group.members.find(m => String(m.user) === String(userId));
      const filter = {
        _id: messageId,
        group: groupId,
        createdAt: { $gte: member.joinedAt },
        deletedFor: { $ne: userId },
      };
      const message = await GroupMessage.findOne(filter).lean();
      if (!message) {
        return res.status(404).json({ success: false, message: "Message not found or access denied" });
      }
      if (!await Group.exists({_id: groupId, isActive: true, members: {$elemMatch: {user: userId, joinedAt: member.joinedAt}}})) {
        return res.status(404).json({success: false, message: "Group membership changed"});
      }
      return await handler(req, res, { userId, group, member, filter, message });
    } catch (error) {
      console.error("Group Message Action Error:", error);
      return res.status(500).json({ success: false, message: "Group message action failed" });
    }
  };
}

async function emitGroupMessageChange(req, event, message, fields) {
  try {
    const io = req.app.get("io");
    if (!io) return;
    const group = await Group.findOne({ _id: message.group, isActive: true })
      .select("members").lean();
    if (!group) return;
    const hidden = new Set((message.deletedFor || []).map(String));
    const payload = { groupId: message.group, messageId: message._id, ...fields };
    for (const member of group.members) {
      if (new Date(member.joinedAt) <= new Date(message.createdAt) && !hidden.has(String(member.user))) {
        io.to(String(member.user)).emit(event, payload);
      }
    }
  } catch (error) {
    console.error("Group Message Notification Error:", error);
  }
}

function groupActionConflict(res) {
  return res.status(409).json({ success: false, message: "Message changed or is no longer available. Please refresh." });
}

// REACTION: same emoji removes it; different emoji replaces it.
const reactToGroupMessage = withGroupMessageAction(async (req, res, ctx) => {
  const { emoji } = req.body || {};
  if (!GROUP_REACTION_EMOJIS.includes(emoji)) {
    return res.status(400).json({ success: false, message: "Invalid emoji" });
  }
  const { filter, userId } = ctx;
  const updated = await GroupMessage.findOneAndUpdate(
    { ...filter, isDeletedForEveryone: { $ne: true } },
    [{ $set: { reactions: { $let: {
      vars: { existing: { $ifNull: ["$reactions", []] } },
      in: { $let: {
        vars: { others: { $filter: { input: "$$existing", as: "r", cond: { $ne: ["$$r.user", userId] } } } },
        in: { $cond: [
          { $gt: [{ $size: { $filter: { input: "$$existing", as: "r", cond: { $and: [
            { $eq: ["$$r.user", userId] }, { $eq: ["$$r.emoji", emoji] },
          ] } } } }, 0] },
          "$$others",
          { $concatArrays: ["$$others", [{ _id: new mongoose.Types.ObjectId(), user: userId, emoji, reactedAt: new Date() }]] },
        ] },
      } },
    } } } }],
    { updatePipeline: true, returnDocument: "after" }
  ).lean();
  if (!updated) return groupActionConflict(res);
  const data = { reactions: updated.reactions };
  await emitGroupMessageChange(req, "group_message_reaction", updated, data);
  return res.json({ success: true, data: { messageId: updated._id, ...data } });
});

// EDIT: sender only, text messages only, within 15 minutes.
const editGroupMessage = withGroupMessageAction(async (req, res, ctx) => {
  const { text } = req.body || {};
  if (typeof text !== "string" || !text.trim() || text.trim().length > 5000) {
    return res.status(400).json({ success: false, message: "Invalid message text" });
  }
  if (String(ctx.message.sender) !== String(ctx.userId)) {
    return res.status(403).json({ success: false, message: "Only the sender can edit this message" });
  }
  if (ctx.message.messageType !== "text" || ctx.message.isDeletedForEveryone) {
    return res.status(400).json({ success: false, message: "Only active text messages can be edited" });
  }
  const cutoff = new Date(Date.now() - GROUP_EDIT_WINDOW);
  const updated = await GroupMessage.findOneAndUpdate(
    { ...ctx.filter, sender: ctx.userId, messageType: "text", isDeletedForEveryone: { $ne: true },
      $and: [{ createdAt: { $gte: cutoff } }] },
    { $set: { text: text.trim(), isEdited: true, editedAt: new Date() } },
    { returnDocument: "after", runValidators: true }
  ).lean();
  if (!updated) return res.status(409).json({ success: false, message: "Edit time expired or message changed" });
  const data = { text: updated.text, isEdited: true, editedAt: updated.editedAt };
  await emitGroupMessageChange(req, "group_message_edited", updated, data);
  return res.json({ success: true, data: { messageId: updated._id, ...data } });
});

// DELETE FOR ME: hide from only this member, including deleted tombstones.
const deleteGroupMessageForMe = withGroupMessageAction(async (req, res, ctx) => {
  const updated = await GroupMessage.findOneAndUpdate(
    ctx.filter, { $addToSet: { deletedFor: ctx.userId } }, { returnDocument: "after" }
  ).lean();
  if (!updated) return groupActionConflict(res);
  const data = { groupId: updated.group, messageId: updated._id };
  req.app.get("io")?.to(String(ctx.userId)).emit("group_message_deleted_for_me", data);
  return res.json({ success: true, data });
});

// DELETE FOR EVERYONE: sender only, within 24 hours.
const deleteGroupMessageForEveryone = withGroupMessageAction(async (req, res, ctx) => {
  if (String(ctx.message.sender) !== String(ctx.userId) || ctx.message.messageType === "system") {
    return res.status(403).json({ success: false, message: "Only the sender can delete this message for everyone" });
  }
  const cutoff = new Date(Date.now() - GROUP_DELETE_WINDOW);
  const updated = await GroupMessage.findOneAndUpdate(
    { ...ctx.filter, sender: ctx.userId, isDeletedForEveryone: { $ne: true },
      messageType: { $ne: "system" }, $and: [{ createdAt: { $gte: cutoff } }] },
    { $set: { text: "This message was deleted", attachment: null, replyTo: null,
      reactions: [], starredBy: [], isVoiceMessage: false, duration: 0,
      isDeletedForEveryone: true, deletedAt: new Date() } },
    { returnDocument: "after", runValidators: true }
  ).lean();
  if (!updated) return res.status(409).json({ success: false, message: "Delete time expired or message changed" });
  await destroyAsset(ctx.message.attachment);
  const data = { text: updated.text, attachment: null, replyTo: null, reactions: [],
    isVoiceMessage: false, duration: 0, isDeletedForEveryone: true, deletedAt: updated.deletedAt };
  await emitGroupMessageChange(req, "group_message_deleted_for_everyone", updated, data);
  return res.json({ success: true, data: { messageId: updated._id, ...data } });
});


// 7. GROUP LIFECYCLE: LEAVE / DELETE FOR EVERYONE
// Deactivate rather than physically erase messages and media.
const deleteGroup = wrap(async (req, res) => {
  const groupId = groupIdOf(req), userId = oid(req.user._id);
  const previous = await Group.findOneAndUpdate(
    { ...memberFilter(groupId, userId), createdBy: userId, ...adminMatch(userId) },
    { $set: { isActive: false } },
    { returnDocument: 'before', runValidators: true }
  ).lean();
  if (!previous) fail(403, 'Group not found or only the creator can delete it');
  notify(req, previous, 'group_deleted', { groupId });
  return ok(res, { groupId }, 'Group deleted for everyone');
});

// The creator remains an admin until the group is deleted.
const leaveGroup = wrap(async (req, res) => {
  const groupId = groupIdOf(req), userId = oid(req.user._id);
  const updated = await Group.findOneAndUpdate(
    { ...memberFilter(groupId, userId), createdBy: { $ne: userId } },
    { $pull: { members: { user: userId } } },
    { returnDocument: 'after', runValidators: true }
  ).lean();
  if (!updated) fail(403, 'Group not found or the creator cannot leave');
  notify(req, updated, 'group_members_updated', { groupId, action: 'removed', userId });
  notifyUser(req, userId, 'group_removed', { groupId, reason: 'left' });
  return ok(res, { groupId }, 'You left the group');
});

module.exports = {
  createGroup, getMyGroups, getGroupInfo,
  addGroupMembers, removeGroupMember,
  updateMemberRole, updateGroupSettings, updateGroupInfo,
  uploadGroupPhoto, getGroupPhoto, deleteGroupPhoto,
  sendGroupMessage, getGroupMessages,
  sendGroupMedia, getGroupMedia,
  reactToGroupMessage, editGroupMessage,
  deleteGroupMessageForMe, deleteGroupMessageForEveryone,
  deleteGroup, leaveGroup,
};
