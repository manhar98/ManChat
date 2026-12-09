const mongoose=require('mongoose');
const schema=new mongoose.Schema({key:{type:String,required:true,unique:true,immutable:true},roomId:{type:String,required:true,unique:true},fingerprint:{type:String,required:true},rotationPending:{type:Boolean,default:false},retiredRoomIds:{type:[String],default:[]}},{timestamps:true});
module.exports=mongoose.model('MatrixRoom',schema);
