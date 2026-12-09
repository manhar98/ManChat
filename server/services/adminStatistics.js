// Aggregate counts only; never retrieve message contents or user records.
async function getStatistics({User,Group,Message,GroupMessage}, now=new Date()) {
  const day=86400000, today=new Date(now); today.setUTCHours(0,0,0,0);
  const start=new Date(+today-29*day);
  const count=(model,filter={})=>model.countDocuments(filter).maxTimeMS(5000).exec();
  const [users,online,offline,blocked,groups,personalMessages,groupMessages,rows]=await Promise.all([
    count(User),count(User,{isOnline:true}),count(User,{isOnline:{$ne:true}}),count(User,{isBlocked:true}),count(Group),count(Message),count(GroupMessage),
    User.aggregate([{$match:{createdAt:{$gte:start,$lte:now}}},{$group:{_id:{$dateToString:{format:'%Y-%m-%d',date:'$createdAt',timezone:'UTC'}},count:{$sum:1}}}]).option({maxTimeMS:5000}).exec()
  ]);
  const map=new Map(rows.map(r=>[r._id,r.count]));
  const growth=Array.from({length:30},(_,i)=>{const date=new Date(+start+i*day).toISOString().slice(0,10);return {date,count:map.get(date)||0};});
  return {users,online,offline,blocked,groups,personalMessages,groupMessages,totalMessages:personalMessages+groupMessages,todayRegistrations:growth[29].count,growth,asOf:now.toISOString()};
}
module.exports={getStatistics};
