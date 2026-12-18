// Cross-platform production build, without depending on npm shell wrappers.
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {parseArgs} from 'node:util';
const {values:{base:requestedBase,'release-network':releaseNetwork,'asset-revision':assetRevision}}=parseArgs({options:{
  base:{type:'string'},'release-network':{type:'string'},'asset-revision':{type:'string'},
}});
if(releaseNetwork!==undefined&&(!['testnet','mainnet'].includes(releaseNetwork)||releaseNetwork!==process.env.VITE_NETWORK||requestedBase!==undefined))
  throw new Error('Release builds require a matching VITE_NETWORK and use relative asset paths.');
if(assetRevision!==undefined&&(!releaseNetwork||!/^[a-z0-9-]{1,48}$/.test(assetRevision)))
  throw new Error('Asset revisions require a release network and a lowercase alphanumeric path segment.');
const base=requestedBase??'./';
if(base!=='./'&&!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(base))throw new Error('Use a hosting base such as /xahauname/');
const require=createRequire(import.meta.url),root=fileURLToPath(new URL('..',import.meta.url));
const check=spawnSync(process.execPath,[require.resolve('typescript/bin/tsc'),'--noEmit'],{cwd:root,stdio:'inherit'});
if(check.status!==0)process.exit(check.status??1);
await build({root,base,configFile:fileURLToPath(new URL('../vite.config.ts',import.meta.url)),
  ...(releaseNetwork?{build:{outDir:`release/${releaseNetwork}`,...(assetRevision?{assetsDir:`assets/${assetRevision}`}:{})}}:{}),
});
