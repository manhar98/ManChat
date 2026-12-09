const types=['personal_message','group_message','voice_call','video_call','group_voice_call','group_video_call','missed_call'];
const validId=v=>typeof v==='string'&&/^[a-f0-9]{24}$/i.test(v);
function parseSettings(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||!Object.keys(body).length||Object.keys(body).some(k=>!types.includes(k)||typeof body[k]!=='boolean')) throw new Error('Invalid notification settings');
 return Object.fromEntries(Object.entries(body));
}
function effectiveSettings(row){return Object.fromEntries(types.map(k=>[k,row?.[k]!==false]));}
function permits(row,type,group){return types.includes(type)&&row?.[type]!==false&&(!group||!(row?.mutedGroups||[]).some(x=>String(x).toLowerCase()===String(group).toLowerCase()));}
function createPreferenceGate(Model){return async (user,type,group=null)=>{if(!validId(String(user))||!types.includes(type)||(group&&!validId(String(group))))return false;const row=await Model.findOne({user}).lean();return permits(row,type,group);};}
function canPush(...args){return createPreferenceGate(require('../models/NotificationPreference'))(...args);}
module.exports={types,validId,parseSettings,effectiveSettings,permits,createPreferenceGate,canPush};
