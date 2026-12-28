const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {setup} = require('./runtime.cjs');
const exposeMemory = require('./memory-export.cjs');

const issuance = new WebAssembly.Module(exposeMemory(fs.readFileSync(process.argv[2])));
const control = new WebAssembly.Module(exposeMemory(fs.readFileSync(process.argv[3])));
const key = name => createHash('sha512').update(name).digest('hex').slice(0,64);
const treasury = Buffer.alloc(20,0x11), buyer = Buffer.alloc(20,0x22);
const values = new Map();
function invoke(txType, account, params) {
    const amount = Buffer.alloc(8);
    amount.writeBigUInt64BE(0x400000000000000cn);
    const fields = new Map([[524289,account],[393217,amount]]);
    return setup({module:txType===99?control:issuance, txType, fields, params:new Map(Object.entries(params)), values, enforceGuards:true}).invoke('hook',0);
}
function configure(mask, sender=treasury) {
    return invoke(99,sender,{xn_reg_locks:Buffer.from([mask])}).text;
}
function register(label, op=2) {
    return invoke(0,op===1?treasury:buyer,{xn_v:Buffer.from([2]),op:Buffer.from([op]),label:Buffer.from(label),tld:Buffer.from('xah')}).text;
}
const policy=Buffer.alloc(68);
policy[0]=2;
policy[1]=8;
values.set(key('_auction_config_v1'),policy);
const prices=Buffer.alloc(81);
prices[0]=1;
values.set(key('_pricing_v1'),prices);
values.set(key('_uri_base_v1'),Buffer.from('https://example.test/'));
assert.equal(configure(7,buyer),'owner only');
assert.equal(configure(16),'bad registration locks');
assert.equal(configure(7),'registration locks set');
for (const label of ['a','ab','abc']) {
    for (const op of [1,2]) assert.equal(register(label,op),'registration length locked');
}
assert.equal(register('abcd'),'auction required');
assert.equal(register('abcde'),'minting');
assert.equal(configure(3),'registration locks set');
assert.equal(register('abc'),'minting');
assert.equal(register('ab'),'registration length locked');
assert.equal(configure(0),'registration locks set');
assert.equal(register('ab'),'minting');
console.log('PASS: treasury lock controls, public and treasury registration, four-character auction reservation, five-character purchase and staged release');
