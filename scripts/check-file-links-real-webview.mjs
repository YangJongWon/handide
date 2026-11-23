// A real VS Code webview, rather than a same-origin iframe stand-in.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright';
import { OUT, startProxy, killTree } from '../.claude/skills/mobilize-editor/scripts/lib/proxy.mjs';

mkdirSync(OUT, { recursive: true });
const runDir = mkdtempSync(join(OUT, 'real-link-'));
const extDir = join(runDir, 'data', 'extensions');
const fixture = join(extDir, 'handide-test.file-links-1.0.0');
const workspace = join(runDir, 'workspace');
mkdirSync(fixture, { recursive: true });
mkdirSync(workspace, { recursive: true });
writeFileSync(join(workspace, 'screen.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z4YQAAAAASUVORK5CYII=', 'base64'));
writeFileSync(join(fixture, 'package.json'), JSON.stringify({ name: 'file-links', publisher: 'handide-test', version: '1.0.0', engines: { vscode: '^1.100.0' }, main: 'extension.cjs', extensionKind: ['workspace'], activationEvents: ['onCommand:handide-test.fileLink'], contributes: { commands: [{ command: 'handide-test.fileLink', title: 'File link fixture' }] } }));
writeFileSync(join(fixture, 'extension.cjs'), `const vscode = require('vscode');
exports.activate = (context) => context.subscriptions.push(vscode.commands.registerCommand('handide-test.fileLink', () => {
 const panel = vscode.window.createWebviewPanel('fileLinkTest', 'File link test', vscode.ViewColumn.One, { enableScripts: true });
 const path = ${JSON.stringify(join(workspace, 'screen.png'))};
 panel.webview.html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><span id="image-link" role="button" tabindex="0" style="cursor:pointer" data-file-reference="true" data-prompt-link-href="' + path + '"><span>Open image</span></span>';
}));`);
const url = pathToFileURL(fixture);
writeFileSync(join(extDir, 'extensions.json'), JSON.stringify([{ identifier: { id: 'handide-test.file-links' }, version: '1.0.0', location: { $mid: 1, fsPath: fixture, path: url.pathname, scheme: 'file' }, relativeLocation: 'handide-test.file-links-1.0.0' }]));

let proxy;
try {
	proxy = await startProxy({ runDir, serverCommit: 'c4453f8ea430795f941c1b2ff6c9321135a74a02' });
	for (const engine of process.argv.includes('--webkit') ? [webkit] : [chromium, webkit]) {
		const browser = await engine.launch();
		try {
			const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, ...(engine === chromium ? { isMobile: true } : {}) });
			const page = await context.newPage();
			const errors = [];
			page.on('pageerror', (error) => errors.push(error.message));
			await page.goto(proxy.url);
			await page.waitForSelector('#hd-root', { state: 'attached', timeout: 45_000 }).catch(async (error) => {
				console.log('Startup diagnostics:', { errors, title: await page.title(), parts: await page.locator('.monaco-workbench').count() });
				throw error;
			});
			await page.waitForFunction(async () => (await (await fetch('/__handide/bridge/status', { headers: { 'x-handide': '1' } })).json()).connected, { timeout: 45_000 });
			await page.waitForFunction(() => !document.getElementById('hd-startup'), { timeout: 45_000 });
			const call = (command) => page.evaluate(async (command) => {
				return (await fetch('/__handide/bridge/call', { method: 'POST', headers: { 'content-type': 'application/json', 'x-handide': '1' }, body: JSON.stringify({ command, args: [] }) })).json();
			}, command);
			assert.equal((await call('handide-test.fileLink')).ok, true);
			let content;
			for (let i = 0; i < 80 && !content; i++) {
				for (const frame of page.frames()) if (await frame.locator('#image-link').count().catch(() => 0)) { content = frame; break; }
				if (!content) await page.waitForTimeout(250);
			}
			assert.ok(content, 'the real extension webview must load');
			await content.locator('#image-link span').tap();
			await page.waitForFunction(() => document.title.includes('screen.png'), { timeout: 15_000 });
			assert.equal(await page.evaluate(() => document.documentElement.dataset.hdView), 'editor');
			assert.deepEqual(errors, []);
			console.log(`PASS ${engine.name()}: actual VS Code webview file-reference tap opens a native image editor`);
			await page.screenshot({ path: join(runDir, engine.name() + '.png') });
			// WebKit startup geometry and slow connections are covered by
			// check-startup-layout; observing a transient cover during its native
			// reload is unreliable in this Windows WebKit automation build.
			if (engine !== chromium) continue;
			// Reload with a saved AI view; check-startup-layout also tests delayed connections.
			await page.evaluate(() => {
				for (const key of Object.keys(localStorage)) if (key.startsWith('handide.view:')) localStorage.setItem(key, 'ai');
			});
			let holdBridge = true;
			await page.route('**/__handide/bridge/status', (route) => holdBridge
				? route.fulfill({ contentType: 'application/json', body: '{"ok":true,"connected":false}' }) : route.continue());
			await page.reload({ waitUntil: 'domcontentloaded' });
			await page.waitForSelector('#hd-startup');
			const startup = await page.locator('#hd-startup').boundingBox();
			assert.equal(startup.width, 390);
			assert.equal(startup.height, 844);
			holdBridge = false;
			await page.waitForSelector('#hd-startup', { state: 'detached', timeout: 45_000 });
			assert.equal(await page.evaluate(() => document.documentElement.dataset.hdView), 'ai');
			console.log(`PASS ${engine.name()}: real reload hides the initial split and restores the saved full-screen AI view`);
		} finally { await browser.close(); }
	}
} finally { killTree(proxy?.child); }
