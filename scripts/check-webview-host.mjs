#!/usr/bin/env node
// The webview host page as handide serves it (proxy/webview.mjs: patchWebviewHost), on the
// VS Code server installed here (~/.vscode/cli/serve-web/<commit>, newest first):
//   - the patches apply (polyfills, same-origin parent, the service worker wait) and the
//     page's CSP carries the new script's hash, or the browser would refuse to run it
//   - the wait for the service worker ends once the page is controlled by the webview's
//     worker even if VS Code's promise never settles (iOS Safari 26: every extension panel
//     stayed blank below its header), at once when it settles, and not for another worker
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { patchWebviewHost } from '../proxy/webview.mjs';

const root = join(process.env.VSCODE_CLI_DATA_DIR || join(homedir(), '.vscode', 'cli'), 'serve-web');
const PRE = ['out', 'vs', 'workbench', 'contrib', 'webview', 'browser', 'pre', 'index.html'];
const builds = existsSync(root)
	? readdirSync(root).map((d) => join(root, d)).filter((d) => existsSync(join(d, ...PRE))).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
	: [];
if (!builds.length) {
	console.log(`SKIP: no VS Code server under ${root} (run handide once)`);
	process.exit(0);
}
const html = readFileSync(join(builds[0], ...PRE), 'utf8');
const out = patchWebviewHost(html);
assert.notEqual(out, html, `the host page of ${builds[0]} was left unpatched: VS Code changed it, see proxy/webview.mjs`);
const script = /<script async type="module">([\s\S]*?)<\/script>/.exec(out)[1];
assert.ok(script.includes('DisposableStack') && script.includes('location.origin === parentOrigin'), 'polyfills and the same-origin parent check');
assert.ok(script.includes('const hdWorkerReady') && script.includes('await hdWorkerReady(workerReady, expectedWorkerVersion);'), 'the service worker wait');
const hash = `sha256-${createHash('sha256').update(script.replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}`;
assert.ok(out.includes(hash), "the page's CSP allows the patched script");
console.log(`PASS: host page patched, CSP hash updated (${builds[0].split(/[\\/]/).pop().slice(0, 10)})`);

const helper = /const hdWorkerReady[\s\S]*?\n\}\);\n/.exec(script)[0];
const never = () => new Promise(() => {});
const path = '/stable-1/static/out/vs/workbench/contrib/webview/browser/pre/';
function environment(scriptURL) {
	let now = 0, serial = 0;
	const timers = new Map();
	const schedule = (fn, ms, repeat = false) => { const id = ++serial; timers.set(id, { fn, at: now + ms, repeat: repeat ? ms : 0 }); return id; };
	const context = { URL, navigator: { language: 'en', serviceWorker: { controller: scriptURL ? { scriptURL } : null } }, location: { href: `https://x${path}index.html` },
		setTimeout: (fn, ms) => schedule(fn, ms), setInterval: (fn, ms) => schedule(fn, ms, true), clearTimeout: (id) => timers.delete(id), clearInterval: (id) => timers.delete(id) };
	vm.createContext(context);
	vm.runInContext(`${helper}; globalThis.run = hdWorkerReady;`, context);
	return { run: (ready) => context.run(ready, 6), timers, advance: (ms) => {
		const until = now + ms;
		for (;;) {
			const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
			if (!next || next[1].at > until) break;
			const [id, entry] = next;
			now = entry.at;
			if (entry.repeat) entry.at += entry.repeat; else timers.delete(id);
			entry.fn();
		}
		now = until;
	} };
}

let env = environment(`https://x${path}service-worker.js?v=6`);
let settled = false;
let ready = env.run(never()).then(() => { settled = true; });
env.advance(1999); await Promise.resolve();
assert.equal(settled, false, 'fallback does not bypass the initial update grace');
env.advance(251); await ready;
assert.equal(env.timers.size, 0, 'fallback completion clears every timer');
for (const worker of [null, 'https://x/__handide/sw.js', 'https://x/other/service-worker.js?v=6', `https://wrong${path}service-worker.js?v=6`, `https://x${path}service-worker.js?v=5`]) {
	env = environment(worker);
	ready = env.run(never());
	env.advance(30_000);
	await assert.rejects(ready, /preparation timed out/);
	assert.equal(env.timers.size, 0, 'timeout clears both delayed and polling timers');
}
env = environment(null);
await env.run(Promise.resolve());
env.advance(60_000);
assert.equal(env.timers.size, 0, 'immediate success never creates a delayed polling leak');
env = environment(null);
await assert.rejects(env.run(Promise.reject(new Error('no sw'))), /no sw/);
env.advance(60_000);
assert.equal(env.timers.size, 0, 'immediate failure never creates a delayed polling leak');
console.log('PASS: matching worker/version fallback, bounded failure, CSP and timer cleanup');
