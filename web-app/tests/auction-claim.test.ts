import assert from 'node:assert/strict';
import test from 'node:test';
import type {XahauNameClient} from '@xahauname/sdk';
import {claimFinalizedAuction} from '../src/auction-claim';

test('a claimed token on a phase-four round resumes without another signature',async()=>{
    const winner='winner';
    const claimed={stage:'claimed',owner:winner,tokenOwner:winner};
    const client={
        signerAddress:winner,
        auction:{inspect:async()=>({round:{phase:4,id:'round',leader:winner}})},
        registrar:{getRegistrationStatus:async()=>claimed}
    } as unknown as XahauNameClient;
    const result=await claimFinalizedAuction(client,'unit.xah','round',()=>assert.fail(),()=>assert.fail());
    assert.equal(result,claimed);
});
