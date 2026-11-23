import {mkdtempSync,mkdirSync} from 'node:fs';import {join} from 'node:path';import {webkit} from 'playwright';
import {OUT,startProxy,killTree} from '../.claude/skills/mobilize-editor/scripts/lib/proxy.mjs';
mkdirSync(OUT,{recursive:true});const runDir=mkdtempSync(join(OUT,'codex-picker-'));let proxy;const browser=await webkit.launch();
try{
 proxy=await startProxy({runDir,serverCommit:'c4453f8ea430795f941c1b2ff6c9321135a74a02'});const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,userAgent:"Mozilla/5.0 (iPhone; CPU iPhone OS 26_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1"});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(proxy.url);await page.waitForSelector('#hd-root',{state:'attached',timeout:45000});
 await page.waitForFunction(async()=>(await(await fetch('/__handide/bridge/status',{headers:{'x-handide':'1'}})).json()).connected,null,{timeout:45000});
 const call=(command,...args)=>page.evaluate(async({command,args})=>(await fetch('/__handide/bridge/call',{method:'POST',headers:{'x-handide':'1','content-type':'application/json'},body:JSON.stringify({command,args})})).json(),{command,args});
 await page.waitForSelector('#hd-startup',{state:'detached',timeout:45000});
 await page.locator('#hd-fab').tap();await page.locator('#hd-menu [data-item="ai"]').tap();
 const views=await call('handide.extensionViews');const codex=views.result?.find(a=>a.extensionId==='openai.chatgpt');console.log('Codex view',codex?.id);if(!codex)throw Error('Codex not found');
 console.log('open',await call('handide.view',{view:'ai',agent:codex.id}));
 await page.waitForTimeout(18000);
 for(let step=0;step<5;step++){let clicked=false;for(const frame of page.frames()){const next=frame.getByRole('button',{name:/^(Next|Get started|Done)$/}).first();if(await next.isVisible().catch(()=>false)){console.log('Onboarding step',step,await next.textContent());await next.tap();clicked=true;await page.waitForTimeout(700);break;}}if(!clicked)break;}
 await page.waitForTimeout(1800);
 let content;for(const frame of page.frames()){
 console.log('frame snapshot',await frame.evaluate(()=>({path:location.pathname,buttons:[...document.querySelectorAll('button,[role="button"],[data-composer-navigation-target]')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0}).slice(-18).map(e=>({tag:e.tagName,text:e.textContent.slice(0,70),nav:e.getAttribute('data-composer-navigation-target'),popup:e.getAttribute('aria-haspopup'),disabled:e.disabled,ariaDisabled:e.getAttribute('aria-disabled')}))})).catch(e=>({error:e.message})));
 if(await frame.locator('[data-composer-navigation-target="reasoning"]').count().catch(()=>0))content=frame;
 }
 await page.screenshot({path:join(runDir,'diagnostic.png')});console.log('artifacts',runDir,'errors',errors.slice(-5));
 if(!content)throw Error('No model selector in snapshot');
 const trigger=content.locator('[data-composer-navigation-target="reasoning"]').first();console.log('before',await trigger.evaluate(e=>({tag:e.tagName,text:e.textContent,disabled:e.disabled,expanded:e.getAttribute('aria-expanded'),state:e.getAttribute('data-state')})));
 await trigger.tap();await page.waitForTimeout(700);
 console.log('after',await trigger.evaluate(e=>({text:e.textContent,disabled:e.disabled,expanded:e.getAttribute('aria-expanded'),state:e.getAttribute('data-state')})));
 console.log('menus',await content.locator('[role="menu"],[data-model-picker-view]').evaluateAll(nodes=>nodes.map(e=>{const r=e.getBoundingClientRect();return{role:e.getAttribute('role'),view:e.getAttribute('data-model-picker-view'),display:getComputedStyle(e).display,rect:{x:r.x,y:r.y,width:r.width,height:r.height},text:e.textContent.slice(0,200)};})));
 await page.screenshot({path:join(runDir,'pickers.png')});console.log('artifacts',runDir);
}finally{await browser.close();killTree(proxy?.child);}
