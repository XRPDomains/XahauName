const assert = require('node:assert/strict');
const {test} = require('node:test');
const {RegistrarModule} = require('../dist');

test('registration locks restrict the selected .xah lengths and require the treasury to update them', async () => {
    let mask=7;
    const ctx={
        registrationLocksSupported:true, treasury:'treasury', signerAddress:()=>'treasury',
        readState:async()=>Buffer.from([mask]),
        submit:async(tx,receipt)=>{
            assert.equal(receipt.handler,'control');
            const p=tx.HookParameters[0].HookParameter;
            assert.equal(Buffer.from(p.HookParameterName,'hex').toString(),'xn_reg_locks');
            mask=parseInt(p.HookParameterValue,16);
        }
    };
    const registrar=new RegistrarModule(ctx);
    for(const label of ['a','ab','abc']) assert.equal(await registrar.isLengthLocked(label,'xah'),true);
    for(const label of ['abcd','abcde']) assert.equal(await registrar.isLengthLocked(label,'xah'),false);
    assert.equal(await registrar.isLengthLocked('ab','xahau'),false);
    await registrar.setRegistrationLocks(3);
    assert.equal(await registrar.isLengthLocked('abc','xah'),false);
    assert.throws(()=>registrar.setRegistrationLocks(16));
    ctx.signerAddress=()=>'buyer';
    assert.throws(()=>registrar.setRegistrationLocks(0),/Treasury/);
    ctx.registrationLocksSupported=false;
    assert.equal(await registrar.registrationLockMask(),0);
    assert.throws(()=>registrar.setRegistrationLocks(0),/upgrade/);
});
