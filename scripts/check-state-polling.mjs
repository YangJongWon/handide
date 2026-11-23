#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';

const source = readFileSync(new URL('../layer/mobile.js', import.meta.url), 'utf8');
const reportSource = readFileSync(new URL('../layer/notification-export.js', import.meta.url), 'utf8');
const fileLinksSource = readFileSync(new URL('../layer/file-links.js', import.meta.url), 'utf8');
const browserName = process.argv.includes('--webkit') ? 'webkit' : 'chromium';
const browser = await ({ chromium, webkit })[browserName].launch();
try {
	const context = await browser.newContext();
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.route('http://polling.test/**', (route) => route.fulfill(route.request().url().endsWith('/file-links.js') ? { contentType: 'text/javascript', body: fileLinksSource } : route.request().url().endsWith('/notification-export.js') ? { contentType: 'text/javascript', body: reportSource } : { contentType: 'text/html', body: '<!doctype html><body></body>' }));
	await page.goto('http://polling.test/');
	const clockStart = new Date('2026-01-01T00:00:00Z');
	await page.clock.install({ time: clockStart });
	await page.clock.pauseAt(clockStart);
	await page.addScriptTag({ type: 'module', content: source.slice(0, source.lastIndexOf('\nmain().catch')) + `
globalThis.pollTest = { calls: [], hidden: false, ignoreNextAbort: false, renders: 0, refreshState, cancelStateRefresh, startStatePolling, bridgeCallWith, api, state, reloadAllExtensions, messages: [] };
pollTest.prepareReload = () => { closeAgents = () => {}; toast = (message) => pollTest.messages.push(message); };
Object.defineProperty(document, 'hidden', { configurable: true, get: () => pollTest.hidden });
renderDrawer = renderMenuHead = () => { pollTest.renders++; };
globalThis.fetch = (url, options = {}) => new Promise((resolve, reject) => {
 const call = { url, signal: options.signal, resolve: (value) => resolve(new Response(JSON.stringify(value))), ignoreAbort: pollTest.ignoreNextAbort };
 pollTest.ignoreNextAbort = false;
 pollTest.calls.push(call);
 if (!call.ignoreAbort) {
  if (options.signal?.aborted) reject(options.signal.reason);
  else options.signal?.addEventListener('abort', () => reject(options.signal.reason), { once: true });
 }
});
pollTest.release = (index, path) => pollTest.calls[index].resolve({ ok: true, result: { editorReveal: 0, active: { path }, folders: [] } });
` });
	await page.waitForFunction(() => !!globalThis.pollTest);

	await page.evaluate(() => { pollTest.requests = Array.from({ length: 5 }, () => pollTest.refreshState()); });
	assert.equal(await page.evaluate(() => pollTest.calls.length), 1, 'five concurrent state refreshes share one fetch');
	assert.ok(await page.evaluate(() => pollTest.requests.every((promise) => promise === pollTest.requests[0])));
	await page.evaluate(async () => { pollTest.release(0, 'first'); await Promise.all(pollTest.requests); });
	assert.equal(await page.evaluate(() => pollTest.state.activePath), 'first');
	console.log(`PASS: ${browserName}: concurrent refreshes share one request`);

	await page.evaluate(() => { pollTest.request = pollTest.refreshState(); });
	await page.clock.fastForward(8100);
	await page.evaluate(() => pollTest.request);
	assert.ok(await page.evaluate(() => pollTest.calls[1].signal.aborted));
	await page.evaluate(async () => { const pending = pollTest.refreshState(); pollTest.release(2, 'recovered'); await pending; });
	assert.equal(await page.evaluate(() => pollTest.state.activePath), 'recovered');
	console.log(`PASS: ${browserName}: a stalled fetch expires and a later refresh recovers`);

	await page.evaluate(() => { pollTest.stop = pollTest.startStatePolling(); });
	await page.clock.fastForward(5000);
	assert.equal(await page.evaluate(() => pollTest.calls.length), 4, 'the polling loop cannot overlap an outstanding request');
	await page.evaluate(() => { pollTest.hidden = true; document.dispatchEvent(new Event('visibilitychange')); });
	assert.ok(await page.evaluate(() => pollTest.calls[3].signal.aborted));
	await page.clock.fastForward(30_000);
	await page.evaluate(() => pollTest.refreshState());
	assert.equal(await page.evaluate(() => pollTest.calls.length), 4, 'hidden documents neither poll nor manually refresh');
	await page.evaluate(() => { pollTest.hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
	assert.equal(await page.evaluate(() => pollTest.calls.length), 5, 'returning to the app refreshes immediately');
	await page.evaluate(() => pollTest.release(4, 'visible'));
	await page.waitForFunction(() => pollTest.state.activePath === 'visible');
	await page.clock.fastForward(999);
	assert.equal(await page.evaluate(() => pollTest.calls.length), 5);
	await page.clock.fastForward(1);
	assert.equal(await page.evaluate(() => pollTest.calls.length), 6, 'the next poll starts one second after completion');
	await page.evaluate(() => { pollTest.stop(); });
	console.log(`PASS: ${browserName}: hidden pause, abort, immediate resume and completion-based scheduling`);

	// An old response must not overwrite state or clear a newer refresh, even if a
	// transport delivers it after cancellation.
	await page.evaluate(() => { pollTest.ignoreNextAbort = true; pollTest.old = pollTest.refreshState(); });
	await page.evaluate(() => {
		pollTest.cancelStateRefresh();
		pollTest.latest = pollTest.refreshState();
		pollTest.release(6, 'stale');
	});
	await page.evaluate(() => pollTest.old);
	await page.evaluate(() => { pollTest.extra = pollTest.refreshState(); });
	assert.equal(await page.evaluate(() => pollTest.calls.length), 8, 'old completion cannot unlock a newer pending refresh');
	await page.evaluate(async () => { pollTest.release(7, 'latest'); await Promise.all([pollTest.latest, pollTest.extra]); });
	assert.equal(await page.evaluate(() => pollTest.state.activePath), 'latest');
	console.log(`PASS: ${browserName}: cancelled late responses cannot overwrite or unlock current state`);

	await page.evaluate(() => { pollTest.long = pollTest.bridgeCallWith({ timeoutMs: 60_000 }, 'long-running-command'); });
	await page.clock.fastForward(30_000);
	assert.equal(await page.evaluate(() => pollTest.calls[8].signal.aborted), false, 'explicit long commands retain their larger budget');
	await page.clock.fastForward(35_100);
	await page.evaluate(() => pollTest.long);
	assert.ok(await page.evaluate(() => pollTest.calls[8].signal.aborted));
	await page.evaluate(() => { pollTest.mail = pollTest.api('/mail', { method: 'POST', body: {} }); });
	await page.clock.fastForward(60_000);
	assert.equal(await page.evaluate(() => pollTest.calls[9].signal), undefined, 'unrelated writes are not assigned a short status-query timeout');
	await page.evaluate(async () => { pollTest.calls[9].resolve({ ok: true }); await pollTest.mail; });
	await page.evaluate(() => {
		pollTest.folder = pollTest.refreshState();
		pollTest.calls[10].resolve({ ok: true, result: { editorReveal: 0, active: { path: 'folder-file' }, folders: [{ path: '/slow-folder', name: 'slow-folder' }] } });
	});
	await page.waitForFunction(() => pollTest.calls.length === 12);
	assert.ok((await page.evaluate(() => pollTest.calls[11].url)).includes('/__handide/fs?'));
	await page.clock.fastForward(8100);
	await page.evaluate(() => pollTest.folder);
	assert.ok(await page.evaluate(() => pollTest.calls[11].signal.aborted), 'directory loading shares the overall state refresh deadline');
	await page.evaluate(() => {
		pollTest.folderRetry = pollTest.refreshState();
		pollTest.calls[12].resolve({ ok: true, result: { editorReveal: 0, active: { path: 'folder-file' }, folders: [{ path: '/slow-folder', name: 'slow-folder' }] } });
	});
	await page.waitForFunction(() => pollTest.calls.length === 14);
	assert.ok((await page.evaluate(() => pollTest.calls[13].url)).includes('/__handide/fs?'));
	await page.evaluate(async () => {
		pollTest.calls[13].resolve({ ok: true, entries: [{ name: 'recovered.txt', path: '/slow-folder/recovered.txt', dir: false }] });
		await pollTest.folderRetry;
	});
	assert.equal(await page.evaluate(() => pollTest.state.tree.get('/slow-folder').entries[0].name), 'recovered.txt', 'a cancelled directory query must recover even when the folder did not change');
	assert.deepEqual(errors, []);
	console.log(`PASS: ${browserName}: directory deadline, command-specific budgets and unrelated writes preserved`);
	await page.evaluate(() => {
		pollTest.prepareReload();
		pollTest.index = pollTest.calls.length;
		pollTest.all = pollTest.reloadAllExtensions();
		pollTest.calls[pollTest.index].resolve({ ok: true, result: { editorReveal: 0 } });
	});
	await page.evaluate(() => pollTest.all);
	assert.match(await page.evaluate(() => pollTest.messages.at(-1)), /Restart the handide server/);
	assert.equal(await page.evaluate(() => pollTest.calls.length - pollTest.index), 1, 'old companions cannot falsely confirm a restart');
	await page.evaluate(() => {
		pollTest.messages = [];
		pollTest.index = pollTest.calls.length;
		pollTest.all = pollTest.reloadAllExtensions();
		pollTest.duplicate = pollTest.reloadAllExtensions();
		pollTest.calls[pollTest.index].resolve({ ok: true, result: { hostId: 'old-host' } });
	});
	assert.ok(await page.evaluate(() => pollTest.all === pollTest.duplicate));
	await page.waitForFunction(() => pollTest.calls.length === pollTest.index + 2);
	await page.evaluate(() => pollTest.calls[pollTest.index + 1].resolve({ ok: true, result: { ok: true, action: 'restart-host' } }));
	await page.clock.fastForward(1000);
	await page.evaluate(() => pollTest.calls[pollTest.index + 2].resolve({ ok: true, result: { hostId: 'old-host' } }));
	await page.clock.fastForward(1000);
	assert.ok(await page.evaluate(() => !pollTest.messages.some((message) => message.includes('host reconnected'))), 'the original host replying is not restart confirmation');
	await page.evaluate(() => pollTest.calls[pollTest.index + 3].resolve({ ok: true, result: { hostId: 'new-host' } }));
	await page.evaluate(() => pollTest.all);
	assert.match(await page.evaluate(() => pollTest.messages.at(-1)), /Extension host reconnected.*Panel loading still needs/);
	await page.evaluate(() => {
		pollTest.index = pollTest.calls.length;
		pollTest.all = pollTest.reloadAllExtensions();
		pollTest.calls[pollTest.index].resolve({ ok: true, result: { hostId: 'old-host' } });
	});
	await page.waitForFunction(() => pollTest.calls.length === pollTest.index + 2);
	await page.evaluate(() => pollTest.calls[pollTest.index + 1].resolve({ ok: true, result: { ok: true, action: 'restart-host' } }));
	await page.clock.fastForward(61_000);
	await page.evaluate(() => pollTest.all);
	assert.match(await page.evaluate(() => pollTest.messages.at(-1)), /Could not confirm a new extension host/);
	assert.deepEqual(errors, []);
	console.log(`PASS: ${browserName}: host identity, legacy companion notice, duplicate restart prevention and bounded failure`);
	await page.evaluate(async () => {
		pollTest.cancelStateRefresh();
		pollTest.state.folder = null;
		for (let i = 0; i < 2; i++) {
			const index = pollTest.calls.length;
			const refresh = pollTest.refreshState();
			pollTest.release(index, 'unchanged');
			await refresh;
			if (i === 0) pollTest.initialRenders = pollTest.renders;
		}
	});
	assert.equal(await page.evaluate(() => pollTest.renders), await page.evaluate(() => pollTest.initialRenders), 'unchanged status replies do not rebuild the file tree');
	await page.evaluate(async () => {
		const index = pollTest.calls.length;
		const refresh = pollTest.refreshState();
		pollTest.release(index, 'changed');
		await refresh;
	});
	assert.ok(await page.evaluate(() => pollTest.renders > pollTest.initialRenders), 'a changed active file still updates the drawer');
	console.log(`PASS: ${browserName}: unchanged state avoids DOM rebuilds while editor changes still render`);
	await context.close();
} finally { await browser.close(); }
