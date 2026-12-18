// Run against the local production build from npm run build:auction-testnet.
import {preview} from 'vite';
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const server=await preview({preview:{host:'127.0.0.1',port:0},logLevel:'error'});
let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(server.resolvedUrls.local[0]+'#/admin',{waitUntil:'domcontentloaded'});
 assert.match(await page.locator('#registry-account').innerText(),/Testnet.*rfCTHEQQ68jDFd4jDa9vTRDEr9wqcC4zhS/);
 await page.locator('#read-settings').click();
 await page.waitForFunction(()=>document.querySelector('#registry-settings')?.textContent.includes('ledger'),null,{timeout:60000});
 assert.equal(await page.locator('#admin-panel').isVisible(),false);
 await page.getByRole('button',{name:'Auctions',exact:true}).click();
 for(const [name,expected] of [['burnproof.xah',/is registered to/],['vnws.xah',/Round [A-F0-9]{64}/]]){
  await page.locator('#auction-name').fill(name);
  await page.locator('#auction-lookup button').click();
  await page.waitForFunction(()=>{const card=document.querySelector('#auction-card');return !!card&&!card.hidden&&card.getAttribute('aria-busy')!=='true'&&!!card.textContent?.trim();},null,{timeout:60000});
  assert.match(await page.locator('#auction-card').textContent()??'',expected);
 }
 await page.goBack();await page.locator('#read-settings').waitFor();assert.deepEqual(errors,[]);
 console.log('Verified the Testnet registry, public settings, disconnected permissions, legacy name, auction round and browser history.');
}finally{await browser?.close();server.httpServer.closeAllConnections();await server.close();}
