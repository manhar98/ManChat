const mongoose=require("mongoose");
const schema=new mongoose.Schema({
  _id:String,
  owner:{type:mongoose.Schema.Types.ObjectId,required:true,index:true},
  peer:{type:mongoose.Schema.Types.ObjectId,required:true},
  keepEmpty:Boolean,
  contact:Boolean
},{versionKey:false});
module.exports=mongoose.models.PersonalChatState||mongoose.model("PersonalChatState",schema);
