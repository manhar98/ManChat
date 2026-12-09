require('dotenv').config();
const mongoose = require('mongoose');
const GroupCall = require('../models/GroupCall');
(async () => {
  try {
    if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
    await mongoose.connect(process.env.MONGO_URI, { autoIndex:false, serverSelectionTimeoutMS:10000 });
    await GroupCall.createIndexes();
    const indexes = await GroupCall.collection.indexes();
    const active = indexes.find(i=>i.name==='one_active_group_call');
    if (!active?.unique || active.key?.group!==1 || active.partialFilterExpression?.status!=='active') throw new Error('Active group call unique index is missing or invalid');
    console.log('GroupCall indexes verified:', indexes.map(i=>i.name).join(', '));
  } catch (error) {
    console.error('GroupCall index creation failed:', error.message);
    process.exitCode=1;
  } finally { await mongoose.disconnect(); }
})();
