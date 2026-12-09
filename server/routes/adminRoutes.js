const router = require('express').Router();
const protect = require('../middleware/authMiddleware');
const AdminGrant = require('../models/AdminGrant');
const { createRequireAdmin } = require('../middleware/requireAdmin');
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(protect, createRequireAdmin(id => AdminGrant.exists({ account: id })));
const Audit=require('../models/AdminAuditEvent');
const audit=require('../services/adminAudit');
async function note(req,action,target){const ok=await audit.record(Audit,req.user._id,action,target);if(!ok)console.error('Admin audit write failed');return ok;}
router.get('/me', (req,res)=>res.json({success:true,role:'admin',accountId:String(req.user._id)}));
router.post('/audit/verify',async(req,res)=>{const auditRecorded=await note(req,'admin.verify',req.user._id);return res.status(auditRecorded?200:503).json({success:auditRecorded,accountId:String(req.user._id)});});
router.get('/audit',async(req,res)=>{try{audit.query(req.query);}catch{return res.status(400).json({success:false});}try{return res.json({success:true,accountId:String(req.user._id),...await audit.list(Audit,req.query)});}catch{return res.status(503).json({success:false});}});
const { getStatistics } = require('../services/adminStatistics');
const models = { User: require('../models/User'), Group: require('../models/Group'), Message: require('../models/Message'), GroupMessage: require('../models/GroupMessage') };
router.get('/statistics', async (req, res) => {
  try { return res.json({ success: true, accountId: String(req.user._id), statistics: await getStatistics(models) }); }
  catch { return res.status(503).json({ success: false, message: 'Statistics unavailable' }); }
});
const {parseQuery,listUsers,changeBlock}=require('../services/adminUsers');
router.get('/users',async(req,res)=>{
 try{parseQuery(req.query);}catch{return res.status(400).json({success:false,message:'Invalid query'});}
 try{return res.json({success:true,accountId:String(req.user._id),...await listUsers(models.User,req.query)});}catch{return res.status(503).json({success:false,message:'Users unavailable'});}
});
router.patch('/users/:id/block',async(req,res)=>{
 try{
 const io=req.app.get('io');
 if(!io)return res.status(503).json({success:false,message:'Socket service unavailable'});
 const code=await changeBlock({User:models.User,AdminGrant,actor:req.user._id,id:req.params.id,blocked:req.body?.blocked,disconnect:id=>io.in(id).disconnectSockets(true)});
 const auditRecorded=code===200?await note(req,req.body.blocked?'user.block':'user.unblock',req.params.id):false;
 return res.status(code===200&&!auditRecorded?503:code).json({success:code===200&&auditRecorded,accountId:String(req.user._id),auditRecorded,message:code===200?(auditRecorded?'Account updated':'Account updated but audit failed; refresh'):'Account update rejected'});
 }catch{return res.status(503).json({success:false,message:'Update could not be confirmed; refresh user list'});}
});
const groupService=require('../services/adminGroups');
router.get('/groups',async(req,res)=>{
 try{groupService.parseQuery(req.query);}catch{return res.status(400).json({success:false,message:'Invalid query'});}
 try{return res.json({success:true,accountId:String(req.user._id),...await groupService.listGroups(models.Group,req.query)});}catch{return res.status(503).json({success:false,message:'Groups unavailable'});}
});
router.patch('/groups/:id/deactivate',async(req,res)=>{
 try{
 const io=req.app.get('io');if(!io)return res.status(503).json({success:false,message:'Socket service unavailable'});
 const code=await groupService.deactivateGroup({Group:models.Group,id:req.params.id,confirm:req.body?.confirm,notify:g=>{for(const m of g.members??[])io.to(String(m.user)).emit('group_deleted',{groupId:String(g._id)});}});
 const auditRecorded=code===200?await note(req,'group.deactivate',req.params.id):false;
 return res.status(code===200&&!auditRecorded?503:code).json({success:code===200&&auditRecorded,accountId:String(req.user._id),auditRecorded,message:code===200?(auditRecorded?'Group deactivated':'Group updated but audit failed; refresh'):'Group update rejected'});
 }catch{return res.status(503).json({success:false,message:'Update could not be confirmed; refresh group list'});}
});
const Report=require('../models/ModerationReport');
const reports=require('../services/adminReports');
router.get('/reports',async(req,res)=>{try{reports.query(req.query);}catch{return res.status(400).json({success:false});}try{return res.json({success:true,accountId:String(req.user._id),...await reports.list(Report,req.query)});}catch{return res.status(503).json({success:false});}});
router.patch('/reports/:id',async(req,res)=>{try{reports.transition(req.body?.status);if(!reports.validId(req.params.id))throw Error();}catch{return res.status(400).json({success:false});}try{const result=await reports.update(Report,req.params.id,req.user._id,req.body.status);const auditRecorded=result?await note(req,'report.'+req.body.status,req.params.id):false;return res.status(result?(auditRecorded?200:503):409).json({success:!!result&&auditRecorded,accountId:String(req.user._id),auditRecorded});}catch{return res.status(503).json({success:false});}});
module.exports = router;
