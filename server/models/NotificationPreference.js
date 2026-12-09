const mongoose = require('mongoose');
const schema = new mongoose.Schema({
 user:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,unique:true},
 personal_message:{type:Boolean,default:true}, group_message:{type:Boolean,default:true},
 voice_call:{type:Boolean,default:true}, video_call:{type:Boolean,default:true},
 group_voice_call:{type:Boolean,default:true}, group_video_call:{type:Boolean,default:true},
 missed_call:{type:Boolean,default:true},
 mutedGroups:{type:[mongoose.Schema.Types.ObjectId],default:[]}
},{timestamps:true});
module.exports=mongoose.model('NotificationPreference',schema);
