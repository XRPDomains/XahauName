import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { Client } from 'xahau';

const [toolchain, output, mode] = process.argv.slice(2);
const modes = ['--recovery-probe', '--mint-reset-probe'];
assert(toolchain && output && (mode === undefined || modes.includes(mode)),
    'Usage: node build-auction-admin.mjs <toolchain-directory> <output.wasm> [--recovery-probe|--mint-reset-probe]');

const resolveToolchain = createRequire(path.resolve(toolchain, 'package.json'));
const compilerDirectory = path.dirname(resolveToolchain.resolve('hooks-compiler'));
const requireFromCompiler = createRequire(path.join(compilerDirectory, 'core.js'));
const compilerPackage = JSON.parse(await readFile(path.join(compilerDirectory, '../package.json'), 'utf8'));
assert.equal(compilerPackage.version, '0.2.0', 'Use hooks-compiler 0.2.0 for this build profile');
const { createApi } = await import(pathToFileURL(path.join(compilerDirectory, 'core.js')));
const binaryen = (await import(pathToFileURL(requireFromCompiler.resolve('binaryen')))).default;
const { compile } = createApi({
    readCleaner: () => readFile(path.join(compilerDirectory, 'hook-cleaner.wasm')),
    loadBinaryen: async () => ({
        ...binaryen,
        readBinary(bytes) {
            const module = binaryen.readBinary(bytes);
            module.optimize = () => {
                binaryen.setAlwaysInlineMaxSize(1_000_000);
                module.runPasses(['remove-unused-brs', 'merge-blocks', 'inlining',
                    'remove-unused-module-elements', 'vacuum']);
            };
            return module;
        }
    })
});

const source = fileURLToPath(new URL('../src/', import.meta.url));
const cli = path.dirname(resolveToolchain.resolve('@xahau/hooks-cli/package.json'));
const headers = path.join(cli, 'dist/npm/src/init/c/contracts/include');
const files = {};
for (const directory of [headers, source]) {
    for (const name of await readdir(directory)) {
        if (name.endsWith('.h')) files[name] = await readFile(path.join(directory, name), 'utf8');
    }
}
files['entry.c'] = '#define XAHAUNAME_AUCTION_PROCEEDS_PROBE 1\n' +
    (mode ? '#define XAHAUNAME_AUCTION_RECOVERY_PROBE 1\n' : '') +
    (mode === '--mint-reset-probe' ? '#define XAHAUNAME_AUCTION_MINT_RESET_PROBE 1\n' : '') +
    await readFile(path.join(source, 'handlers/admin.c'), 'utf8');
const { wasm } = await compile({ files, entry: 'entry.c', opt: '-Os' });
assert(WebAssembly.validate(wasm) && wasm.length < 65536, 'Invalid or oversized Hook WASM');

const client = new Client('wss://xahau-test.net');
try {
    await client.connect();
    assert.equal(client.networkID, 21338);
    const { result } = await client.request({
        command: 'hook_validate', code: Buffer.from(wasm).toString('hex').toUpperCase()
    });
    assert(result.valid === true, JSON.stringify(result));
    await writeFile(output, wasm, { flag: 'wx' });
    console.log(JSON.stringify({
        bytes: wasm.length,
        hookHash: createHash('sha512').update(wasm).digest('hex').slice(0, 64).toUpperCase(),
        instructions: result.instruction_count_hook,
        output
    }));
} finally {
    if (client.isConnected()) await client.disconnect();
}
