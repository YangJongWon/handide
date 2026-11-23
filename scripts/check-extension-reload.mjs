#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { chromium, webkit, devices } from 'playwright';
import { OUT, ROOT, startProxy, killTree } from '../.claude/skills/mobilize-editor/scripts/lib/proxy.mjs';
import { grantTrust, trustDisabled } from '../.claude/skills/mobilize-editor/scripts/lib/trust.mjs';

// Run the real handler with controlled command failures before the live UI check.
const source = readFileSync(join(ROOT, 'extension/extension.js'), 'utf8');
const handler = source.slice(source.indexOf('const RELOAD_HOME ='), source.indexOf('/** Opens extension management'));
const saved = new Map();
let failure = false, activationFailure = false, moves = [], activationCalls = 0;
const ext = { isActive: true, packageJSON: { contributes: { views: { test: [{ id: 'test.view', type: 'webview' }] } } }, activate: async () => { activationCalls++; if (activationFailure) throw Error('activation failed'); } };
const sandbox = {
 console: { info() {}, warn() {} }, BORROWED_KEY: 'borrowed', BORROW_HOME: 'borrow', BUILTIN_HOMES: {},
 memento: { get: (key) => saved.get(key), update: async (key, value) => saved.set(key, value) },
 vscode: { extensions: { getExtension: (id) => id === 'test.extension' ? ext : null }, commands: { getCommands: async () => [] } },
 extensionViews: () => [{ extensionId: 'test.extension', id: 'workbench.view.extension.test' }], showView: async () => {},
 run: async (command, args) => { moves.push({ command, ...args }); if (failure && args.destinationId.endsWith('handide-reload')) throw Error('move failed'); },
};
vm.createContext(sandbox); vm.runInContext(handler, sandbox);
failure = true;
assert.equal((await sandbox.reloadExtension({ id: 'test.extension' })).ok, false, 'command errors must not report success');
assert.equal(moves.at(-1).destinationId, 'workbench.view.extension.test', 'restore the original location after a failed move');
failure = false; activationFailure = true; ext.isActive = false;
assert.match((await sandbox.reloadExtension({ id: 'test.extension' })).error, /activation failed/);
ext.isActive = true; moves = [];
assert.equal((await sandbox.reloadExtension({ id: 'missing.extension' })).ok, false);
const p1 = sandbox.reloadExtension({ id: 'test.extension' });
const p2 = sandbox.reloadExtension({ id: 'test.extension' });
assert.equal(p1, p2, 'double clicks must share the recovery operation');
assert.equal((await p1).status, 'requested');
assert.equal(activationCalls, 1, 'an already active extension is not restarted');
assert.ok(moves.every((call) => call.command === 'vscode.moveViews'), 'never invoke global webview reload or host restart');
saved.set('handide.reloadingViews', { views: [{ id: 'test.view', home: 'borrow' }] });
await sandbox.restoreReloadViews();
assert.equal(moves.at(-1).destinationId, 'borrow', 'an interrupted recreation restores the recorded original container');
assert.equal(saved.get('handide.reloadingViews'), undefined);
assert.equal((await sandbox.restartExtensionHost()).action, 'reload-window', 'unsupported web commands must use an explicit window reload');
sandbox.vscode.commands.getCommands = async () => ['workbench.action.restartExtensionHost'];
sandbox.setTimeout = (callback) => { sandbox.restartTask = callback; };
const moveCount = moves.length;
assert.equal((await sandbox.restartExtensionHost()).action, 'restart-host');
assert.equal(moves.length, moveCount, 'restart is deferred until its recovery method can reach the browser');
await sandbox.restartTask();
assert.equal(moves.at(-1).command, 'workbench.action.restartExtensionHost');
console.log('PASS: command/activation failures, location restoration, duplicate suppression and no global reload');
if (process.argv.includes('--unit-only')) process.exit(0);

mkdirSync(OUT, { recursive: true });
const runDir = mkdtempSync(join(OUT, 'reload-'));
const extDir = join(runDir, 'data/extensions/handide.reload-fixture-1.0.0');
mkdirSync(extDir, { recursive: true });
const manifest = {
 name: 'reload-fixture', publisher: 'handide', version: '1.0.0', engines: { vscode: '^1.100.0' }, main: './extension.js', activationEvents: ['*'], extensionKind: ['workspace'],
 contributes: {
  viewsContainers: {
   secondarySidebar: ['reload-target', 'reload-control'].map((id) => ({ id, title: id, icon: 'icon.svg' })),
   activitybar: [{ id: 'reload-borrowed', title: 'reload-borrowed', icon: 'icon.svg' }],
  },
  views: Object.fromEntries(['reload-target', 'reload-control', 'reload-borrowed'].map((id) => [id, [{ id: `${id}.view`, name: id, type: 'webview' }]])),
 },
};
writeFileSync(join(extDir, 'package.json'), JSON.stringify(manifest));
writeFileSync(join(extDir, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="currentColor" d="M1 1h14v14H1z"/></svg>');
writeFileSync(join(extDir, 'extension.js'), `
const vscode = require('vscode');
exports.activate = (context) => {
 const counts = {}, disposed = {}, views = new Map();
 for (const id of ['reload-target', 'reload-control', 'reload-borrowed']) context.subscriptions.push(vscode.window.registerWebviewViewProvider(id+'.view', {
  resolveWebviewView(view) {
   counts[id] = (counts[id] || 0) + 1; views.set(id, view);
   view.onDidDispose(() => { disposed[id] = (disposed[id] || 0) + 1; if (views.get(id) === view) views.delete(id); });
   view.webview.html = '<!doctype html><body><div data-fixture="'+id+'" id="'+(counts[id] === 1 && id !== 'reload-control' ? 'fixture-failed' : 'fixture-ready')+'">'+id+' generation '+counts[id]+'</div></body>';
  }
 }, { webviewOptions: { retainContextWhenHidden: true } }));
 context.subscriptions.push(vscode.commands.registerCommand('handide.reloadFixtureStatus', () => ({ pid: process.pid, counts, disposed })));
};
`);
const fileUrl = pathToFileURL(extDir);
writeFileSync(join(runDir, 'data/extensions/extensions.json'), JSON.stringify([{ identifier: { id: 'handide.reload-fixture' }, version: '1.0.0', relativeLocation: 'handide.reload-fixture-1.0.0', location: { $mid: 1, fsPath: extDir, path: fileUrl.pathname, scheme: 'file' }, metadata: { source: 'vsix' } }]));

let proxy, browser, page;
try {
 const commit = JSON.parse(readFileSync(join(ROOT, 'layer/selectors.json'), 'utf8')).testedWith.commit;
 proxy = await startProxy({ runDir, serverCommit: commit });
 const engine = process.argv.includes('--webkit') ? 'webkit' : 'chromium';
 browser = await ({ chromium, webkit })[engine].launch();
 const { defaultBrowserType, ...device } = devices['iPhone 14'];
 const context = await browser.newContext({ ...device, locale: 'en-US' });
 page = await context.newPage();
 await page.route('**/__handide/mobile.js?*', async (route) => {
  const response = await route.fetch();
  await route.fulfill({ response, body: await response.text() + `
const originalReloadBridge = bridgeCallWith;
globalThis.reloadCheck = { state, ready: () => !!stopStatePolling, pending: () => pendingExtensionReload, pendingAll: () => pendingAllReload, restore: () => { bridgeCallWith = originalReloadBridge; },
 fail: () => { const original = bridgeCallWith; bridgeCallWith = (opts, command, ...args) => command === 'handide.reloadExtension' ? Promise.resolve({ ok: false, error: 'fixture-recovery-failed' }) : original(opts, command, ...args); }
};` });
 });
 await page.goto(proxy.url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
 await page.waitForSelector('#hd-fab', { timeout: 120_000 });
 if (!(await trustDisabled(page))) await grantTrust(page);
 await page.waitForFunction(async () => (await (await fetch('/__handide/bridge/status', { headers: { 'x-handide': '1' } })).json()).connected, null, { timeout: 90_000 });
 await page.waitForFunction(() => globalThis.reloadCheck?.ready(), null, { timeout: 90_000 });
 await page.locator('#hd-fab').click();
 await page.locator('#hd-menu [data-item="ai"]').click();
 await page.locator('#hd-viewbar [data-act="agents"]').waitFor();
 const call = (command, ...args) => page.evaluate(async ({ command, args }) => {
  const r = await (await fetch('/__handide/bridge/call', { method: 'POST', headers: { 'content-type': 'application/json', 'x-handide': '1' }, body: JSON.stringify({ command, args, timeoutMs: 20_000 }) })).json();
  if (!r.ok) throw Error(r.error); return r.result;
 }, { command, args });
 const frameWith = async (selector) => {
  for (let i = 0; i < 200; i++) {
   for (const frame of page.frames()) if (await frame.locator(selector).count().catch(() => 0)) return;
   await page.waitForTimeout(100);
  }
  throw Error('webview did not render '+selector);
 };
 await call('handide.view', { view: 'ai', agent: 'workbench.view.extension.reload-control' });
 await frameWith('#fixture-ready');
 const before = await call('handide.reloadFixtureStatus');
 for (const id of ['reload-target', 'reload-borrowed']) {
  await call('handide.view', { view: 'ai', agent: `workbench.view.extension.${id}` });
  await frameWith(`[data-fixture="${id}"]#fixture-failed`);
  // Use the actual per-agent button in the mobile list.
  await page.locator('#hd-viewbar [data-act="agents"]').click();
  const row = page.locator(`#hd-agents [data-order-id="workbench.view.extension.${id}"]`);
  await row.locator('[data-reload]').click();
  await page.evaluate(() => reloadCheck.pending());
  await frameWith(`[data-fixture="${id}"]#fixture-ready`);
  assert.match(await page.locator('#hd-toast').innerText(), /recreation requested/, 'the UI must distinguish request dispatch from renderer readiness');
  const after = await call('handide.reloadFixtureStatus');
  assert.equal(after.pid, before.pid, 'individual recovery must not restart the extension host');
  assert.ok(after.counts[id] >= 2 && after.disposed[id] >= 1, 'the provider must be invoked on a new view');
  assert.equal(after.counts['reload-control'], before.counts['reload-control'], 'other webviews must not reload');
  console.log(`PASS: ${engine}: ${id}: error HTML replaced by provider recreation, host and unrelated view preserved`);
 }
 // Inject at the bridge boundary: service-worker-controlled requests can bypass
 // Playwright network routes, especially in WebKit.
 await page.evaluate(() => reloadCheck.fail());
 await page.locator('#hd-viewbar [data-act="agents"]').click();
 await page.locator('#hd-agents [data-order-id="workbench.view.extension.reload-target"] [data-reload]').click();
 await page.evaluate(() => reloadCheck.pending());
 assert.match(await page.locator('#hd-toast').innerText(), /could not be reloaded.*fixture-recovery-failed/, 'a rejected recreation must be shown as a failure');
 console.log(`PASS: ${engine}: the real button displays recovery failures instead of success`);
 const logRoot = join(runDir, 'data/data/logs');
 let recoveryText = '';
 for (let i = 0; i < 30 && !recoveryText.includes('recreate webview dispatched'); i++) {
  await page.waitForTimeout(100);
  recoveryText = readdirSync(logRoot, { recursive: true }).filter((file) => file.endsWith('handide Recovery.log')).map((file) => readFileSync(join(logRoot, file), 'utf8')).join('\n');
 }
 assert.match(recoveryText, /recreate webview requested: handide.reload-fixture/);
 assert.match(recoveryText, /recreate webview dispatched: handide.reload-fixture/);
 console.log(`PASS: ${engine}: recovery requests are persisted in the handide Recovery log`);
 await page.evaluate(() => reloadCheck.restore());
 await call('handide.view', { view: 'ai', agent: 'workbench.view.extension.reload-target' });
 const oldHost = await call('handide.state');
 await page.locator('#hd-viewbar [data-act="reloadAll"]').click();
 // A new document may load its module through the service worker and bypass the
 // test hook. Confirm the restart through the real bridge and rendered UI.
 await page.waitForFunction(async (hostId) => {
  try {
   const response = await fetch('/__handide/bridge/call', { method: 'POST', headers: { 'content-type': 'application/json', 'x-handide': '1' }, body: JSON.stringify({ command: 'handide.state', args: [], timeoutMs: 2000 }) });
   const value = await response.json();
   return value.ok && value.result?.hostId && value.result.hostId !== hostId;
  } catch { return false; }
 }, oldHost.hostId, { timeout: 90_000, polling: 1000 });
 await page.waitForFunction(() => document.getElementById('hd-toast')?.innerText.includes('Extension host reconnected'), null, { timeout: 90_000 });
 const newHost = await call('handide.state');
 assert.notEqual(newHost.hostId, oldHost.hostId, 'the whole-host button must confirm a different host instance');
 assert.equal(newHost.agent, oldHost.agent, 'host restart must restore the selected agent');
 assert.match(await page.locator('#hd-toast').innerText(), /Extension host reconnected.*Panel loading still needs/);
 await frameWith('[data-fixture="reload-target"]#fixture-failed');
 console.log(`PASS: ${engine}: a real new host with a failed renderer is reported as host reconnection, not panel recovery`);
 await page.screenshot({ path: join(runDir, 'recovered.png') });
 console.log('artifacts: '+runDir);
 await context.close();
} catch (error) {
 if (page) {
  await page.screenshot({ path: join(runDir, 'failed.png') }).catch(() => {});
  console.log(await page.evaluate(() => ({ view: globalThis.reloadCheck?.state.view, bridge: globalThis.reloadCheck?.state.bridge, bar: document.getElementById('hd-viewbar')?.outerHTML.slice(0, 700) })).catch(() => ({})));
 }
 console.log('artifacts: '+runDir);
 throw error;
} finally { await browser?.close(); killTree(proxy?.child); }
