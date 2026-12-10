'use strict';

const PLAN = Object.freeze([
  { collection: 'users', label: 'Unique mobile index', field: 'phone', type: 'unique' },
  { collection: 'smsotpchallenges', label: 'OTP expiry TTL', field: 'expiresAt', type: 'ttl' },
  { collection: 'authratelimits', label: 'Rate limit expiry TTL', field: 'expiresAt', type: 'ttl' },
]);

function singleField(index, field) {
  return !!index?.key && Object.keys(index.key).length === 1 && index.key[field] === 1;
}
function fullIndex(index) {
  return !index.sparse && !index.partialFilterExpression;
}
function matches(index, spec) {
  if (!singleField(index, spec.field) || !fullIndex(index)) return false;
  if (spec.type === 'ttl') return index.expireAfterSeconds === 0;
  return index.unique === true && index.expireAfterSeconds === undefined &&
    (!index.collation || index.collation.locale === 'simple');
}

// Metadata-only: never read user records or perform writes.
async function checkOtpIndexes(db) {
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name));
  const results = [];
  for (const spec of PLAN) {
    const { collection, label } = spec;
    if (!names.has(collection)) {
      results.push({ collection, label, status: 'MISSING_COLLECTION' });
      continue;
    }
    const indexes = await db.collection(collection).listIndexes().toArray();
    if (!Array.isArray(indexes)) throw Error('Invalid index metadata');
    const match = indexes.some(i => matches(i, spec));
    const same = indexes.some(i => singleField(i, spec.field));
    // A second TTL index could delete accounts or active OTP/counter documents.
    const unsafeTTL = indexes.some(i => i.expireAfterSeconds !== undefined &&
      !(spec.type === 'ttl' && matches(i, spec)));
    results.push({ collection, label, status: unsafeTTL ? 'REVIEW_UNEXPECTED_TTL' : match ? 'READY' : same ? 'REVIEW_OPTIONS' : 'MISSING_INDEX' });
  }
  return results;
}
module.exports = { checkOtpIndexes };
