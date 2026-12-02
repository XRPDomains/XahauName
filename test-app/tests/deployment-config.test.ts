import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveAppDeployment} from '../src/config';
import {TESTNET} from '../../packages/sdk/src/deployments';
import handlers from '../../hook/config/handlers.json';

const deployment = {
    ...TESTNET,
    treasury:'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
    expectedNetworkId:21337,
};

test('mainnet DApp requires explicit network identity and the complete distinct Hook chain',()=>{
    const config = resolveAppDeployment({network:'mainnet',deployment});
    assert.deepEqual(config.expectedHookOrder,handlers);
    const hashes = {...deployment.hookHashes};
    delete hashes.admin;
    for (const invalid of [
        {...deployment,expectedNetworkId:undefined},
        {...deployment,treasury:TESTNET.treasury},
        {...deployment,hookHashes:hashes},
        {...deployment,hookHashes:{...deployment.hookHashes,admin:deployment.hookHashes!.issuance}},
    ]) {
        assert.throws(()=>resolveAppDeployment({network:'mainnet',deployment:invalid}),/requires a verified deployment/);
    }
    assert.equal(resolveAppDeployment({network:'testnet'}).treasury,TESTNET.treasury);
});
