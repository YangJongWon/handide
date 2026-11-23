#!/usr/bin/env node
// Exercise the actual mobile layer in a browser without starting an editor server.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import vm from 'node:vm';
import { chromium, devices } from 'playwright';

const source = readFileSync(new URL('../layer/mobile.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../layer/mobile.css', import.meta.url), 'utf8');
const exportSource = readFileSync(new URL('../layer/notification-export.js', import.meta.url), 'utf8');
const fileLinksSource = readFileSync(new URL('../layer/file-links.js', import.meta.url), 'utf8');
// A push received with no page open is still recorded, even across overlapping events.
const handlers = new Map();
let savedPushes = [];
let displayedPushes = 0;
const worker = {
 navigator: { language: 'en' },
 addEventListener: (name, fn) => handlers.set(name, fn),
 registration: { showNotification: async () => displayedPushes++ },
 clients: { matchAll: async () => [] },
};
vm.runInNewContext(readFileSync(new URL('../layer/sw.js', import.meta.url), 'utf8'), {
 self: worker, Response, URL,
 caches: { open: async () => ({ match: async () => new Response(JSON.stringify(savedPushes)), put: async (_, response) => { savedPushes = await response.json(); } }) },
});
const pendingPushes = [];
for (let i = 0; i < 105; i++) handlers.get('push')({ data: { json: () => ({ title: `Download ${i}`, body: 'Finished' }) }, waitUntil: (p) => pendingPushes.push(p) });
await Promise.all(pendingPushes);
assert.equal(displayedPushes, 105);
assert.equal(savedPushes.length, 100);
assert.equal(savedPushes[0].text, 'Download 104');
console.log('PASS: background push history, overlapping events and 100-entry limit');
const boot = source.slice(0, source.lastIndexOf('\nmain().catch')) + `
globalThis.alertTest = { toast, showAlert, showUploaded, watchAwayWork, awayWork, state, expireAlerts, showNotice, el, recordNotification, renderNotificationHistory, loadPushHistory, installGestures, notificationMail };
document.documentElement.classList.add('hd-mobile', 'hd-menu-open');
document.body.append(el('div', {id:'hd-menu'}, buildSettings()), buildNotificationWindow(),
 el('div', {id:'hd-toast', class:'hd-alert', hidden:true}),
 el('div', {id:'hd-alerts'}, el('div', {id:'hd-upload', class:'hd-alert', hidden:true}), el('div', {id:'hd-away', class:'hd-alert', hidden:true})));
renderNotificationHistory();
`;
mkdirSync('check-output/notifications', { recursive: true });
const browser = await chromium.launch();
try {
 for (const name of ['Pixel 7', 'iPhone 14']) {
  const { defaultBrowserType, ...device } = devices[name];
  const context = await browser.newContext({ ...device, locale: 'en-US' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('http://handide.test/**', (route) => route.fulfill(route.request().url().endsWith('/file-links.js') ? { contentType:'application/javascript', body:fileLinksSource } : route.request().url().endsWith('/notification-export.js')
   ? { contentType:'application/javascript', body:exportSource }
   : { contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body></body>' }));
  const load = async () => {
   await page.goto('http://handide.test/');
   await page.addStyleTag({ content: css });
   await page.addScriptTag({ content: boot, type: 'module' });
   await page.waitForFunction(() => !!globalThis.alertTest);
   await page.evaluate(() => { document.getElementById('hd-settings').hidden = false; });
   assert.ok(await page.locator('#hd-notification-history').isHidden());
   await page.locator('#hd-notification-open').tap();
   assert.ok(await page.locator('#hd-notification-history').isVisible());
   assert.ok(await page.evaluate(() => {
    const box = document.getElementById('hd-notification-history').getBoundingClientRect();
    return box.x === 0 && box.y === 0 && Math.abs(box.width - document.documentElement.clientWidth) <= 1 && Math.abs(box.height - document.documentElement.clientHeight) <= 1;
   }), 'history opens in a separate full-screen window');
  };
  await load();
  await page.evaluate(() => alertTest.toast('A dismissible notification'));
  await page.locator('#hd-toast .hd-alert-close').tap();
  assert.ok(await page.locator('#hd-toast').isHidden());
  await page.evaluate(() => alertTest.showAlert('hd-toast', 'Expires automatically', { duration: 100 }));
  await page.waitForFunction(() => document.getElementById('hd-toast').hidden);

  await page.evaluate(() => alertTest.showUploaded('.handide/uploads/screenshot.png', 'Please check this screenshot: .handide/uploads/screenshot.png'));
  await page.locator('#hd-upload .hd-alert-close').tap();
  assert.ok(await page.locator('#hd-upload').isHidden());
  await page.evaluate(() => {
   alertTest.showAlert('hd-upload', 'Suspended phone');
   document.getElementById('hd-upload').dataset.expires = String(Date.now() - 1);
   alertTest.expireAlerts();
  });
  assert.ok(await page.locator('#hd-upload').isHidden());

  await page.evaluate(async () => {
   alertTest.state.bridge = true;
   alertTest.state.keysOn = true; // keep the automatic handover out of this UI check
   globalThis.fetch = async () => new Response(JSON.stringify({ agents: [{ sessionId:'conv-1', status:'busy', kind:'claude', mine:false }], left:[{pid:42,cmd:'msedge.exe'}] }));
   await alertTest.watchAwayWork();
  });
  await page.locator('#hd-away .hd-alert-close').tap();
  await page.evaluate(() => alertTest.watchAwayWork());
  assert.ok(await page.locator('#hd-away').isHidden(), 'polling must not resurrect a dismissed notification');
  assert.equal(await page.locator('#hd-left').count(), 0, 'obsolete process warnings are gone');
  assert.equal(await page.locator('#hd-notification-list li').count(), 5, 'polls do not duplicate history');

  await load();
  assert.equal(await page.locator('#hd-notification-list li').count(), 5, 'history survives a reload');
  assert.equal(await page.locator('#hd-notification-list button').count(), 0, 'history is read-only, including image paths');
  assert.ok((await page.locator('#hd-notification-list').innerText()).includes('.handide/uploads/screenshot.png'));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  if (name === 'iPhone 14') await page.evaluate(() => {
   for (const [key, value] of Object.entries({ '--hd-bg':'#fafafd', '--hd-fg':'#222', '--hd-muted':'#666', '--hd-key-bg':'#eaeaea', '--hd-border':'#dedede', '--hd-btn-bg':'#2866c9' })) document.documentElement.style.setProperty(key, value);
  });
  await page.screenshot({ path: `check-output/notifications/${name.replaceAll(' ', '-')}.png` });

  await page.locator('[data-history-action="clear"]').tap();
  assert.equal(await page.evaluate(() => localStorage.getItem('handide.notifications')), null);
  assert.ok((await page.locator('#hd-notification-list').textContent()).includes('No notifications yet'));
  await load();
  assert.ok((await page.locator('#hd-notification-list').textContent()).includes('No notifications yet'));

  await page.evaluate(() => { for (let i=0;i<105;i++) alertTest.recordNotification('Message ' + i); });
  assert.equal(await page.locator('#hd-notification-list li').count(), 100);
  assert.equal(await page.locator('#hd-notification-list li').first().locator('span').textContent(), 'Message 104');
  assert.ok(await page.locator('#hd-notification-history').isVisible());
  const historyScroll = await page.evaluate(() => {
   const list = document.getElementById('hd-notification-list');
   list.scrollTop = 100;
   const scrolled = list.scrollTop > 0;
   list.scrollTop = 0;
   return scrolled;
  });
  assert.ok(historyScroll, 'history scrolls inside its separate window');
  await page.locator('.hd-notification-head button').tap();
  assert.ok(await page.locator('#hd-notification-history').isHidden());
  await page.locator('#hd-notification-open').tap();
  await page.evaluate(() => { alertTest.state.menuOpen = true; alertTest.installGestures(); });
  const listBox = await page.locator('#hd-notification-list').boundingBox();
  const cdp = await context.newCDPSession(page);
  const x = listBox.x + listBox.width / 2;
  const y = listBox.y + 30;
  await cdp.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{x,y}] });
  for (let i=1;i<=8;i++) await cdp.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x,y:y+i*10}]});
  await cdp.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
  await cdp.detach();
  assert.ok(await page.evaluate(() => alertTest.state.menuOpen), 'scrolling history must not close the menu');
  await page.evaluate(async () => {
   Object.defineProperty(globalThis, 'caches', { configurable: true, value: { open: async () => ({ match: async () => new Response(JSON.stringify([{text:'Background download', detail:'Finished while closed', at:Date.now()+1000}])), delete: async () => true }) } });
   await alertTest.loadPushHistory();
  });
  assert.equal(await page.locator('#hd-notification-list li').first().locator('span').textContent(), 'Background download');
  const downloading = page.waitForEvent('download');
  await page.locator('[data-history-action="export"]').tap();
  const download = await downloading;
  const exported = readFileSync(await download.path(), 'utf8');
  assert.ok(download.suggestedFilename().endsWith('.txt'));
  assert.ok(exported.includes('Entries: 100'));
  assert.ok(exported.includes('Finished while closed'));
  assert.ok(exported.includes('Message 104'));
  await page.locator('#hd-notification-email').fill('recipient@example.com');
  await page.locator('.hd-notification-recipient button').tap();
  assert.equal(await page.evaluate(() => localStorage.getItem('handide.notificationEmail')), 'recipient@example.com');
  await page.locator('.hd-notification-mail button').tap();
  await page.locator('.hd-mail-settings input[name="from"]').fill('sender@example.com');
  await page.locator('.hd-mail-settings input[name="host"]').fill('smtp.example.com');
  await page.locator('.hd-mail-settings input[name="user"]').fill('sender@example.com');
  await page.locator('.hd-mail-settings input[name="password"]').fill('test-only-app-password');
  await page.evaluate(() => {
   globalThis.fetch = async (url, request) => {
    const body = request?.body ? JSON.parse(request.body) : null;
    if (String(url).endsWith('/settings')) { globalThis.savedSender = body; return new Response(JSON.stringify({ok:true,configured:true,passwordSet:true,host:body.host,port:body.port,secure:body.secure,from:body.from,user:body.user})); }
    globalThis.sentReport = body;
    return new Response(JSON.stringify({ok:true}));
   };
  });
  await page.locator('.hd-mail-settings button[type="submit"]').tap();
  await page.waitForFunction(() => !document.querySelector('.hd-mail-settings'));
  assert.equal(await page.evaluate(() => globalThis.savedSender.host), 'smtp.example.com');
  await page.locator('[data-history-action="email"]').tap();
  await page.waitForFunction(() => !!globalThis.sentReport);
  assert.equal(await page.evaluate(() => globalThis.sentReport.to), 'recipient@example.com');
  assert.equal(await page.evaluate(() => globalThis.sentReport.entries.length), 100);
  assert.equal(await page.evaluate(() => 'password' in globalThis.sentReport), false);
  assert.ok((await page.locator('#hd-notification-mail-status').textContent()).includes('mail server'));
  await page.locator('.hd-notification-mail button').tap();
  assert.equal(await page.locator('.hd-mail-settings input[name="password"]').inputValue(), '', 'saved sender password must never be displayed');
  await page.locator('.hd-notice-close').tap();
  await load();
  assert.equal(await page.locator('#hd-notification-email').inputValue(), 'recipient@example.com', 'recipient email survives a reload');
  await page.evaluate(() => alertTest.showNotice(alertTest.el('strong', {}, 'Dismissible dialog')));
  await page.locator('.hd-notice-close').tap();
  assert.equal(await page.locator('#hd-notice').count(), 0);
  await page.evaluate(() => {
   Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('storage blocked'); } });
   alertTest.recordNotification('Memory fallback one');
   alertTest.recordNotification('Memory fallback two');
   alertTest.renderNotificationHistory();
  });
  assert.equal(await page.locator('#hd-notification-list li', {hasText:'Memory fallback'}).count(), 2);
  await page.evaluate(() => {
   Object.defineProperty(navigator, 'clipboard', { configurable:true, value:{ writeText:async (text) => { globalThis.copiedUpload = text; } } });
   alertTest.showUploaded('new-image.png', 'Please check this screenshot: new-image.png');
  });
  await page.locator('#hd-upload .hd-alert-content').tap();
  await page.waitForFunction(() => globalThis.copiedUpload === 'Please check this screenshot: new-image.png');
  assert.ok(await page.locator('#hd-upload').isHidden(), 'the live upload action still copies and closes');
  assert.deepEqual(errors, []);
  console.log(`PASS: ${name}: alert lifecycle, persistent history, full file export, saved recipient, sender settings and email attachment request`);
  await context.close();
 }
} finally {
 await browser.close();
}
