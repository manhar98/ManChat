const mongoose=require('mongoose');
const {actions}=require('../services/adminAudit');
const schema=new mongoose.Schema({actor:{type:mongoose.Schema.Types.ObjectId,required:true},target:{type:mongoose.Schema.Types.ObjectId,required:true},action:{type:String,enum:actions,required:true}},{timestamps:{createdAt:true,updatedAt:false}});
schema.index({createdAt:-1,_id:-1});schema.index({action:1,createdAt:-1,_id:-1});
module.exports=mongoose.model('AdminAuditEvent',schema);
