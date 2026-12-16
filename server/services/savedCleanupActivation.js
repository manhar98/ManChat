"use strict";
const {createSavedCleanupRuntime}=require("./savedCleanupRuntime");
const {isDedicatedSavedAsset}=require("../utils/savedMediaAssetIdentity");

function readCleanupMode(env=process.env){
  const mode=env.MANCHAT_SAVED_MEDIA_CLEANUP_MODE ?? "review";
  if(!["review","active"].includes(mode))throw new Error("Invalid MANCHAT_SAVED_MEDIA_CLEANUP_MODE");
  if(mode==="active" && env.MANCHAT_SAVED_MEDIA_CLEANUP_ACK!=="DELETE_CONFIRMED_SAVED_MEDIA")
    throw new Error("Active saved media cleanup requires explicit acknowledgment");
  return mode;
}

function createRestrictedDestroy(uploader){
  if(typeof uploader?.destroy!=="function")throw new Error("Cloudinary deletion provider unavailable");
  return async (publicId,options)=>{
    if(!isDedicatedSavedAsset(publicId,options?.resource_type) ||
       options?.type!=="authenticated" || options?.invalidate!==true)
      throw new Error("Unsafe saved media deletion request blocked");
    return uploader.destroy(publicId,{
      resource_type:options.resource_type,
      type:"authenticated",
      invalidate:true,
    });
  };
}

function createConfiguredSavedCleanupRuntime({
  env=process.env,
  makeRuntime=createSavedCleanupRuntime,
  getUploader=()=>require("../config/cloudinary").uploader,
}={}){
  const mode=readCleanupMode(env);
  if(mode==="review")return makeRuntime({allowDeletion:false});
  // Deliberately start with a small operational budget: at most one
  // eligible tombstone and one failed upload queue job per process/pass.
  return makeRuntime({
    allowDeletion:true,
    batchSize:1,
    destroy:createRestrictedDestroy(getUploader()),
  });
}
function hasUniqueAssetIndex(indexes){
  return indexes.some(index=>{
    const key=index.key;
    return index.unique===true && !index.sparse && !index.partialFilterExpression &&
      key && Object.keys(key).length===2 && key.publicId===1 && key.resourceType===1;
  });
}

async function verifySavedCleanupIndexes({env=process.env,models}={}){
  if(readCleanupMode(env)!=="active")return;
  const required=models || [
    require("../models/SavedUploadTracking"),
    require("../models/SavedMediaCleanup"),
    require("../models/SavedMediaDeletionLock"),
  ];
  if(required.length!==3)throw new Error("Cleanup index checklist incomplete");
  for(const model of required){
    const indexes=await model.collection.indexes();
    if(!hasUniqueAssetIndex(indexes))throw new Error("Required unique cleanup asset index missing: "+model.modelName);
  }
}

module.exports={readCleanupMode,createRestrictedDestroy,createConfiguredSavedCleanupRuntime,hasUniqueAssetIndex,verifySavedCleanupIndexes};
