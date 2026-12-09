const actions=['user.block','user.unblock','group.deactivate','report.reviewed','report.resolved','report.dismissed','admin.verify'];
const validId=id=>typeof id==='string'&&/^[a-f0-9]{24}$/i.test(id);
function event(actor,action,target){actor=String(actor);target=String(target);if(!validId(actor)||!validId(target)||!actions.includes(action))throw Error('Invalid audit event');return {actor,action,target};}
async function record(Model,actor,action,target){try{await Model.create(event(actor,action,target));return true;}catch{return false;}}
function query(q){const page=q.page===undefined?1:Number(q.page);if(typeof q.page==='object'||!Number.isInteger(page)||page<1||page>1000)throw Error('Invalid page');const action=q.action??'all';if(action!=='all'&&!actions.includes(action))throw Error('Invalid action');return {page,filter:action==='all'?{}:{action}};}
async function list(Model,q){const {page,filter}=query(q);const [total,rows]=await Promise.all([Model.countDocuments(filter),Model.find(filter).select('_id actor action target createdAt').sort({createdAt:-1,_id:-1}).skip((page-1)*20).limit(20).lean()]);return {total,page,events:rows.map(r=>({id:String(r._id),actor:String(r.actor),target:String(r.target),action:r.action,createdAt:r.createdAt}))};}
module.exports={actions,event,record,query,list};
