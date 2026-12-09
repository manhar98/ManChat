const mongoose=require('mongoose');
const schema=new mongoose.Schema({reporter:{type:mongoose.Schema.Types.ObjectId,required:true},target:{type:mongoose.Schema.Types.ObjectId,required:true},kind:{type:String,enum:['user','group'],required:true},reason:{type:String,enum:['spam','harassment','impersonation','other'],required:true},status:{type:String,enum:['pending','reviewed','dismissed','resolved'],default:'pending'},reviewedBy:mongoose.Schema.Types.ObjectId},{timestamps:true});
schema.index({reporter:1,kind:1,target:1},{unique:true,partialFilterExpression:{status:'pending'}});
schema.index({status:1,createdAt:-1,_id:-1});
module.exports=mongoose.model('ModerationReport',schema);
