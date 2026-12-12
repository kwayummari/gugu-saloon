const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeOrder, cents, businessDate } = require('../services/orderService');
const actor = { id: 1, companyId: 1, branch: 1 };
const input = { name: 'Test', phone: '+255 712-345-678', randomNumber: '222222', companyId: 1, branchId: 1,
  services: [{ serviceId:1, workerId:1 },{ serviceId:2, workerId:2 },{ serviceId:3, workerId:3 }] };
test('JSON and form-encoded service lists produce the same three-worker request', () => {
  const one = normalizeOrder(input,actor), two = normalizeOrder({...input,services:JSON.stringify(input.services)},actor);
  assert.deepEqual(one.items,two.items); assert.equal(one.requestHash,two.requestHash); assert.equal(one.phone,'255712345678');
});
test('duplicate services, missing workers, empty lines, and scope spoofing are rejected', () => {
  for(const services of [[],[{serviceId:1}],[{serviceId:1,workerId:1},{serviceId:1,workerId:2}],'broken']) assert.throws(()=>normalizeOrder({...input,services},actor));
  assert.throws(()=>normalizeOrder({...input,managerId:2},actor),error=>error.status===403);
  assert.throws(()=>normalizeOrder({...input,companyId:2},actor),error=>error.status===403);
});
test('legacy one-service requests remain supported',()=>{
  const order=normalizeOrder({...input,services:undefined,hairStyleId:1,hairDresserId:1},actor);assert.deepEqual(order.items,[{serviceId:1,workerId:1}]);
});
test('prices use exact cents and reject negative or malformed amounts',()=>{
  assert.equal(cents('0.10')+cents('0.20'),30);for(const value of ['-1','NaN','1.001','',null]) assert.throws(()=>cents(value));
});
test('business date uses the 8am Tanzania cutoff independently of server timezone',()=>{
  assert.equal(businessDate(new Date('2026-12-12T04:59:59Z')),'2026-12-11');
  assert.equal(businessDate(new Date('2026-12-12T05:00:00Z')),'2026-12-12');
});

const { validateServiceCombination } = require('../services/orderService');
test('hairstyles and standalone washing or kuchambua are supported without duplicate categories', () => {
  const line = serviceType => ({ serviceType });
  for (const types of [['washing'], ['kuchambua'], ['washing','kuchambua'], ['hairdressing'], ['hairdressing','washing'], ['hairdressing','kuchambua'], ['hairdressing','washing','kuchambua']]) {
    assert.doesNotThrow(() => validateServiceCombination(types.map(line)));
  }
  for (const types of [[], ['unknown'], ['hairdressing','hairdressing'], ['hairdressing','washing','washing']]) {
    assert.throws(() => validateServiceCombination(types.map(line)), /at most one hairstyle/);
  }
});
