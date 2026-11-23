#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { chromium, devices } from 'playwright';
import { createAgentOrder } from '../proxy/agent-order.mjs';
import { createBridge } from '../proxy/bridge.mjs';

const dataDir = mkdtempSync(join(tmpdir(), 'handide-order-'));
const route = createAgentOrder({ dataDir });
let unavailable = false;
const bridge = createBridge({ token: 'order-test', log: () => {} });
bridge.layerRoute('/__handide/agent-order', route);
const source = readFileSync(new URL('../layer/mobile.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../layer/mobile.css', import.meta.url), 'utf8');
const exportSource = readFileSync(new URL('../layer/notification-export.js', import.meta.url), 'utf8');
const fileLinksSource = readFileSync(new URL('../layer/file-links.js', import.meta.url), 'utf8');
const items = ['Alpha', 'Beta', 'Codex', 'Claude Code', 'Chat'].map((title, i) => ({ id: `view:${i}`, title, extension: title, ...(i < 4 ? {extensionId:i===0?'Extension.0':`extension.${i}`} : {}) }));
const boot = source.slice(0, source.lastIndexOf('\nmain().catch')) + `
document.documentElement.classList.add('hd-mobile');
state.config={companion:{mode:'extension'}};
state.selectors={partTitleLabels:{auxiliarybar:'#test-agent-title'}};
state.agents=null;
state.bridge=true;
globalThis.selectedAgents=[];
bridgeCall=async (command,...args)=>{ if(command==='handide.view') selectedAgents.push(args); return command==='handide.extensionViews'?${JSON.stringify(items)}:[]; };
globalThis.orderTest={state,closeAgents,toggleAgents,setAgentHidden,agentOrder};
document.body.append(el('div',{id:'hd-viewbar',style:'top:0;left:0;width:100%;height:40px'},el('span',{id:'test-agent-title'},'Codex')),
 el('div',{id:'hd-agents',hidden:true}),el('div',{id:'hd-toast',class:'hd-alert',hidden:true}));
await toggleAgents();
globalThis.orderReady=true;
`;
const server = http.createServer((req, res) => {
 if (req.url.startsWith('/__handide/agent-order')) {
  if (unavailable) { res.writeHead(503,{'content-type':'application/json'}); return res.end('{"ok":false}'); }
  return void bridge.handleLayer(req,res,'/__handide/agent-order');
 }
 if (req.url === '/notification-export.js') { res.setHeader('content-type','text/javascript'); return res.end(exportSource); }
 if (req.url === '/file-links.js') { res.setHeader('content-type','text/javascript'); return res.end(fileLinksSource); }
 res.setHeader('set-cookie','vscode-tkn=order-test; Path=/; SameSite=Lax');
 res.setHeader('content-type','text/html');
 res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body></body>');
});
await new Promise((resolve)=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}`;
assert.equal((await fetch(url+'/__handide/agent-order')).status,403);
assert.equal((await route({ids:[null]},{method:'POST'})).error,'invalid-order');
mkdirSync('check-output/agent-order',{recursive:true});
const browser=await chromium.launch();
try {
 for (const name of ['Pixel 7','iPhone 14']) {
  await route({ids:[]},{method:'POST'});
  const {defaultBrowserType,...device}=devices[name];
  let context=await browser.newContext({...device,locale:'en-US'});
  let page=await context.newPage();
  const errors=[];
  const load=async()=>{
   page.on('pageerror',(e)=>errors.push(e.message));
   await page.goto(url);
   await page.addStyleTag({content:css});
   await page.addScriptTag({type:'module',content:boot});
   await page.waitForFunction(()=>globalThis.orderReady);
   await page.waitForFunction(()=>!orderTest.agentOrder.loading);
  };
  const ids=()=>page.locator('#hd-agents > [data-order-id]').evaluateAll((rows)=>rows.map((row)=>row.dataset.orderId));
  const saved=async()=> (await route(null,{method:'GET'})).ids;
  const drag=async(from,to,cancel=false)=>{
   const handle=await page.locator(`[data-agent-drag="${from}"]`).boundingBox();
   const target=await page.locator(`[data-order-id="${to}"]`).boundingBox();
   const cdp=await context.newCDPSession(page);
   const x=handle.x+handle.width/2,y=handle.y+handle.height/2,end=target.y+4;
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
   for(let i=1;i<=10;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+(end-y)*i/10}]});
   await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
   await cdp.detach();
   await page.waitForFunction(()=>!orderTest.agentOrder.saving);
  };
  await load();
  assert.deepEqual(await ids(),items.map((a)=>a.id));
  assert.equal(await page.locator('[data-settings="extension.0"]').count(),1,'extension IDs are canonicalized before visibility matching');
  await drag('view:2','view:0');
  assert.deepEqual(await ids(),['view:2','view:0','view:1','view:3','view:4']);
  assert.deepEqual(await saved(),await ids());
  assert.equal(await page.evaluate(()=>selectedAgents.length),0,'drag must not select or reload an extension');
  assert.equal(await page.locator('#hd-agents > :last-child').getAttribute('data-agent'),'manage');
  await load();
  assert.deepEqual(await ids(),await saved(),'same-browser reload restores order');
  await context.close();
  context=await browser.newContext({...device,locale:'en-US'});
  page=await context.newPage();
  await load();
  assert.deepEqual(await ids(),await saved(),'a new browser session restores the PC-saved order');
  await page.evaluate(async()=>{orderTest.setAgentHidden('extension.1',true);orderTest.closeAgents();await orderTest.toggleAgents();});
  await drag('view:4','view:2');
  assert.equal((await saved())[2],'view:1','a hidden view keeps its saved slot');
  await page.evaluate(async()=>{orderTest.setAgentHidden('extension.1',false);orderTest.closeAgents();await orderTest.toggleAgents();});
  assert.deepEqual(await ids(),await saved());
  const before=await ids();
  await drag(before[0],before[3],true);
  assert.deepEqual(await ids(),before,'a cancelled drag restores the original order');
  assert.deepEqual(await saved(),before,'a cancelled drag is not saved');
  await page.locator(`[data-agent-drag="${before[0]}"]`).focus();
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(()=>!orderTest.agentOrder.saving);
  assert.equal((await ids())[1],before[0],'keyboard ordering works');
  assert.deepEqual(await saved(),await ids());
  unavailable=true;
  await page.locator(`[data-agent-drag="${before[0]}"]`).focus();
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(()=>!orderTest.agentOrder.saving);
  const pendingOrder=await ids();
  assert.ok(await page.evaluate(()=>orderTest.agentOrder.dirty));
  await load();
  assert.deepEqual(await ids(),pendingOrder,'an unavailable PC cannot overwrite the pending local order');
  unavailable=false;
  await load();
  assert.deepEqual(await saved(),pendingOrder,'a pending order is retried after reconnect');
  await page.evaluate(async()=>{
   orderTest.state.agents.push(...Array.from({length:20},(_,i)=>({id:'view:extra-'+i,title:'Extra '+i,extensionId:'extension.extra-'+i,extension:'Extra'})));
   orderTest.closeAgents();await orderTest.toggleAgents();
  });
  const first=(await ids())[0];
  const grip=await page.locator(`[data-agent-drag="${first}"]`).boundingBox();
  const list=await page.locator('#hd-agents').boundingBox();
  const cdp=await context.newCDPSession(page);
  const x=grip.x+grip.width/2,y=grip.y+grip.height/2,end=list.y+list.height-10;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for(let i=1;i<=10;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+(end-y)*i/10}]});
  await page.waitForTimeout(350);
  assert.ok(await page.locator('#hd-agents').evaluate((node)=>node.scrollTop>0),'dragging near the edge scrolls a long list');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await cdp.detach();
  await page.waitForFunction(()=>!orderTest.agentOrder.saving);
  assert.deepEqual(await saved(),await ids());
  const reopened=createAgentOrder({dataDir});
  assert.deepEqual((await reopened(null,{method:'GET'})).ids,await ids(),'the saved file survives recreating the server service');
  await page.screenshot({path:`check-output/agent-order/${name.replaceAll(' ','-')}.png`});
  assert.deepEqual(errors,[]);
  await context.close();
  console.log(`PASS: ${name}: touch drag, no accidental selection, browser/session/server persistence, hidden views, cancellation and keyboard ordering`);
 }
} finally {await browser.close();server.closeAllConnections();server.close();}
