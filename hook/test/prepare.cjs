const fs=require('fs');const root=process.env.HOOK_TEST_ARTIFACT_DIR || require('node:path').resolve(__dirname,'../build/current');const memoryExport=require('./memory-export.cjs');
const runtime=fs.readFileSync(__dirname+'/runtime.cjs','utf8');
for(const kind of JSON.parse(fs.readFileSync(require('node:path').resolve(__dirname,'../config/handlers.json')))){
 const dir=root+'/'+kind;fs.writeFileSync(dir+'/probe.wasm',memoryExport(fs.readFileSync(dir+'/xahau-name-hook.cleaned.wasm')));fs.writeFileSync(dir+'/runtime.cjs',runtime);
}
