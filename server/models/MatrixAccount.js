const mongoose = require('mongoose');
const schema = new mongoose.Schema({account:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,unique:true,immutable:true},matrixUserId:{type:String,required:true,unique:true,immutable:true}}, {timestamps:true});
module.exports = mongoose.model('MatrixAccount',schema);
