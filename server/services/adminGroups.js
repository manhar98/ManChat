const ID=/^[a-f0-9]{24}$/i;
const fields='_id name isActive createdBy members.user members.role createdAt updatedAt';
function parseQuery(q={}){
 const {search='',filter='all',page='1'}=q;
 if(typeof search!=='string'||search.length>80||!['all','active','inactive'].includes(filter)||typeof page!=='string'||!/^\d{1,4}$/.test(page)||+page<1||+page>1000)throw Error('Invalid query');
 const where={};if(search.trim())where.name={$regex:search.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),$options:'i'};
 if(filter!=='all')where.isActive=filter==='active';return {where,page:+page,limit:20};
}
function safeGroup(g){const members=Array.isArray(g.members)?g.members:[];return {id:String(g._id),name:String(g.name??''),active:g.isActive===true,creatorId:String(g.createdBy??''),memberCount:members.length,adminCount:members.filter(m=>m.role==='admin').length,createdAt:g.createdAt??null,updatedAt:g.updatedAt??null};}
async function listGroups(Group,q){const {where,page,limit}=parseQuery(q);const [rows,total]=await Promise.all([Group.find(where).select(fields).sort({_id:-1}).skip((page-1)*limit).limit(limit).lean(),Group.countDocuments(where)]);return {groups:rows.map(safeGroup),total,page,limit};}
async function deactivateGroup({Group,id,confirm,notify}){
 if(typeof id!=='string'||!ID.test(id)||confirm!==true)return 400;
 const previous=await Group.findOneAndUpdate({_id:id,isActive:true},{$set:{isActive:false}},{returnDocument:'before',runValidators:true,projection:{_id:1,'members.user':1}}).lean();
 if(!previous)return 409;
 await notify(previous);return 200;
}
module.exports={parseQuery,safeGroup,listGroups,deactivateGroup};
