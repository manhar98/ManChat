const test=require('node:test');const assert=require('node:assert/strict');
const {checkProductionConfig}=require('../services/productionConfigCheck');
const env={CLIENT_URL:'https://chat.example',MATRIX_BASE_URL:'https://matrix.example',MATRIX_ADMIN_TOKEN:'test',JWT_SECRET:'x'.repeat(32),MONGO_URI:'test'};
test('HTTPS origins accepted by checklist',()=>assert.deepEqual(checkProductionConfig(env),[]));
test('HTTP and path origins rejected',()=>assert.equal(checkProductionConfig({...env,CLIENT_URL:'http://chat.example',MATRIX_BASE_URL:'https://matrix.example/path'}).length,2));
test('missing credentials reported without values',()=>assert.equal(checkProductionConfig({}).length,5));
test('client-exposed secrets rejected without values',()=>{const issues=checkProductionConfig({...env,VITE_MATRIX_ADMIN_TOKEN:'private-value'});assert.equal(issues.length,1);assert(!issues[0].includes('private-value'));});
