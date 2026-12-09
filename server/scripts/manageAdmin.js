// Run only on a trusted server terminal, with operator-controlled database credentials.
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const AdminGrant = require('../models/AdminGrant');
async function main() {
  const [action, id, ...extra] = process.argv.slice(2);
  if (!['grant', 'revoke'].includes(action) || !/^[a-f0-9]{24}$/i.test(id || '') || extra.length) throw Error('Usage: node scripts/manageAdmin.js grant|revoke USER_OBJECT_ID');
  if (!process.env.MONGO_URI) throw Error('MONGO_URI required');
  await mongoose.connect(process.env.MONGO_URI);
  if (action === 'grant') {
    if (!await User.exists({ _id: id, isBlocked: false, isPhoneVerified: true })) throw Error('Account missing, blocked or not phone verified');
    await AdminGrant.init();
    await AdminGrant.updateOne({ account: id }, { $setOnInsert: { account: id } }, { upsert: true });
    console.log('Admin permission granted:', id);
  } else {
    await AdminGrant.deleteMany({ account: id });
    console.log('Admin permission revoked:', id);
  }
}
main().catch(e => { console.error('Admin operation failed:', e.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
