const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('classic script initializes without Node globals or a module loader', async () => {
    const context = vm.createContext({TextEncoder, TextDecoder, URL, WebSocket: class {}, setTimeout, clearTimeout});
    const source = readFileSync(path.join(__dirname, '../dist/browser.iife.js'), 'utf8');
    vm.runInContext(source, context);
    const names = context.XahauNameSDK.createResolver({network: 'testnet'});
    await assert.rejects(() => names.resolve('hello.eth'), /Use a \.xah name/);
    await assert.rejects(() => names.getProfile('hello.eth'), /Use a \.xah name/);
});
