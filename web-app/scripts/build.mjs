// Cross-platform production build, without depending on npm shell wrappers.
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {parseArgs} from 'node:util';
const releaseFolders=new Map([['testnet','xahauname'],['mainnet','xahauname-mainnet']]);
const {values:{base:requestedBase,'release-network':releaseNetwork}}=parseArgs({options:{
  base:{type:'string'},'release-network':{type:'string'},
}});
const releaseFolder=releaseFolders.get(releaseNetwork);
if(releaseNetwork!==undefined&&(!releaseFolder||releaseNetwork!==process.env.VITE_NETWORK||requestedBase!==undefined))
  throw new Error('Release builds derive the hosting base from the matching VITE_NETWORK.');
const base=releaseFolder?`/${releaseFolder}/`:requestedBase??'./';
if(base!=='./'&&!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(base))throw new Error('Use a hosting base such as /xahauname/');
const require=createRequire(import.meta.url),root=fileURLToPath(new URL('..',import.meta.url));
const check=spawnSync(process.execPath,[require.resolve('typescript/bin/tsc'),'--noEmit'],{cwd:root,stdio:'inherit'});
if(check.status!==0)process.exit(check.status??1);
await build({root,base,configFile:fileURLToPath(new URL('../vite.config.ts',import.meta.url)),
  ...(releaseFolder?{build:{outDir:`release/${releaseNetwork}/${releaseFolder}`}}:{}),
});
