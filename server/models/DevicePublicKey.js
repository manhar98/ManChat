const mongoose=require('mongoose');
const schema=new mongoose.Schema({account:{type:mongoose.Schema.Types.ObjectId,required:true,unique:true,immutable:true},key:{kty:String,crv:String,x:String,y:String},fingerprint:{type:String,required:true,immutable:true}},{timestamps:true});
module.exports=mongoose.model('DevicePublicKey',schema);
