const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {createRequire} = require('node:module');
const {pathToFileURL} = require('node:url');

const releaseDir = 'hook/toolchain/auction-release';
const profiles = [
    ['issuance', '-O2', ['AUCTION_RECOVERY_PROBE', 'NATIVE_OWNER_BURN_PROBE', 'AUCTION_AWARD_PROBE']],
    ['set-address', '-O2'], ['authorization', '-O2'], ['set-text', '-O2'],
    ['auction', '-Oz', ['AUCTION_BID_PROBE', 'AUCTION_CLAIM_WITNESS']], ['control', '-Os'],
    ['admin', '-Os', ['AUCTION_PROCEEDS_PROBE', 'AUCTION_RECOVERY_PROBE', 'AUCTION_MINT_RESET_PROBE']],
    ['claim', '-O2', ['AUCTION_CLAIM_WITNESS']], ['burn', '-O2'], ['profile', '-Os']
];
const sha256 = data => createHash('sha256').update(data).digest('hex');
const hookHash = data => createHash('sha512').update(data).digest('hex').slice(0,64).toUpperCase();

async function rebuild(repo, commit, expected, candidateDir) {
    assert(/^[a-f0-9]{40}$/.test(commit), 'Pass a full release source commit');
    const git = args => execFileSync('git', args, {cwd:repo});
    assert.equal(git(['rev-parse',commit+'^{commit}']).toString().trim(),commit);
    const source = file => git(['show',commit+':'+file]);
    const toolchain = path.join(repo,releaseDir);
    for (const file of ['package.json','package-lock.json','build.cjs']) {
        const working = fs.readFileSync(path.join(toolchain,file),'utf8').replaceAll('\r\n','\n');
        assert.equal(working, source(releaseDir+'/'+file).toString().replaceAll('\r\n','\n'),file+' differs from source commit');
    }
    const req = createRequire(path.join(toolchain,'package.json'));
    const standard = await import(pathToFileURL(req.resolve('hooks-compiler')));
    const compilerDir = path.dirname(req.resolve('hooks-compiler'));
    const compilerRequire = createRequire(path.join(compilerDir,'core.js'));
    const cli = path.dirname(req.resolve('@xahau/hooks-cli/package.json'));
    const include = path.join(cli,'dist/npm/src/init/c/contracts/include');
    const headers = {};
    for (const name of fs.readdirSync(include).filter(n=>n.endsWith('.h')))
        headers[name]=fs.readFileSync(path.join(include,name),'utf8');
    const sourceHashes={};
    for (const file of git(['ls-tree','--name-only',commit+':hook/src']).toString().trim().split('\n').filter(n=>n.endsWith('.h'))) {
        const bytes=source('hook/src/'+file);
        headers[file]=bytes.toString(); sourceHashes[file]=sha256(bytes);
    }
    const {createApi}=await import(pathToFileURL(path.join(compilerDir,'core.js')));
    const binaryen=(await import(pathToFileURL(compilerRequire.resolve('binaryen')))).default;
    const admin=createApi({
        readCleaner:()=>fs.promises.readFile(path.join(compilerDir,'hook-cleaner.wasm')),
        loadBinaryen:async()=>({...binaryen,readBinary(bytes){
            const mod=binaryen.readBinary(bytes);
            mod.optimize=()=>{binaryen.setAlwaysInlineMaxSize(1000000);mod.runPasses(['remove-unused-brs','merge-blocks','inlining','remove-unused-module-elements','vacuum']);};
            return mod;
        }})
    });
    const builds=[];
    for (const [i,[name,opt,defines=[]]] of profiles.entries()) {
        const file=name==='set-text'?releaseDir+'/text-shared.c':'hook/src/handlers/'+name+'.c';
        const bytes=source(file);
        const prefix=defines.map(d=>'#define XAHAUNAME_'+d+' 1\n').join('');
        const entry=prefix+bytes.toString().replaceAll('#include "../','#include "');
        const {wasm}=await (name==='admin'?admin:standard).compile({files:{...headers,'entry.c':entry},entry:'entry.c',opt});
        assert(WebAssembly.validate(wasm)&&wasm.length<65536,name+' invalid WASM');
        assert.equal(hookHash(wasm),expected[i],name+' rebuilt hash differs');
        assert.deepEqual(Buffer.from(wasm),fs.readFileSync(path.join(candidateDir,name+'.wasm')),name+' candidate bytes differ');
        builds.push({slot:i+1,name,file,opt,defines,sourceSha256:sha256(bytes),sha256:sha256(wasm),hookHash:expected[i],bytes:wasm.length});
    }
    return {commit,compiler:'hooks-compiler@0.2.0',lockSha256:sha256(source(releaseDir+'/package-lock.json')),headerSha256:sourceHashes,builds};
}
module.exports={rebuild,profiles,hookHash};
