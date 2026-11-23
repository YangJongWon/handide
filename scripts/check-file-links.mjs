import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { chromium, webkit } from 'playwright';
import { parseFileLink, fileLinkFromEvent } from '../layer/file-links.js';
import { patchWebviewHost } from '../proxy/webview.mjs';

for (const [href, expected] of [
	['C:\\project\\선택 화면.png', 'C:\\project\\선택 화면.png'],
	['file:///C:/project/selection%20screen.png', 'C:/project/selection screen.png'],
	['/C:/project/screen.png', 'C:/project/screen.png'],
	['/home/project/screen.png', '/home/project/screen.png'],
	['screenshots/screen.png', 'screenshots/screen.png'],
	['src/main.ts:12:3', 'src/main.ts'],
	['src/main.ts#L12', 'src/main.ts'],
]) assert.equal(parseFileLink(href)?.path, expected);
for (const href of ['https://example.com/image.png', '#section', 'command:delete', 'javascript:alert(1)', 'data:text/html,x', '//other/file.png', 'file://remote/share.png', 'settings', 'file:///bad%ZZ.png']) assert.equal(parseFileLink(href), null, href);

const source = readFileSync(new URL('../layer/mobile.js', import.meta.url), 'utf8');
const selectors = JSON.parse(readFileSync(new URL('../layer/selectors.json', import.meta.url), 'utf8'));
const receiver = source.slice(source.indexOf('async function openWebviewFileLink('), source.indexOf('function installLocalLinks()'));
const frameClicks = source.slice(source.indexOf('function installLinkDropPreview()'), source.indexOf('function closePreview()'));
const original = `const ORIGINAL = true;
defaultScript.textContent = getVsCodeApiScript();
if (hostname === parentOriginHash || hostname.startsWith(parentOriginHash + '.')) {}
contentWindow.addEventListener('click', handleInnerClick);`;
const hash = createHash('sha256').update(original).digest('base64');
const patched = patchWebviewHost(`<meta content="sha256-${hash}"><script async type="module">${original}</script>`);
assert.ok(patched.includes("contentWindow.addEventListener('click', hdHandleFileLink, true)"));
const hostHelper = patched.slice(patched.indexOf('const hdParseFileLink'), patched.indexOf('const ORIGINAL'));

for (const engine of [chromium, webkit]) {
	const browser = await engine.launch();
	try {
		const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
		await page.route('http://links.test/**', (route) => route.fulfill({ contentType: 'text/html', body: route.request().url().endsWith('/frame') ? '<!doctype html><body></body>' : '<!doctype html><html class="hd-mobile"><body><iframe src="/frame"></iframe></body></html>' }));
		await page.goto('http://links.test/');
		await page.addScriptTag({ content: `
			const BASE = '/__handide/';
			const parseFileLink = ${parseFileLink.toString()};
			const fileLinkFromEvent = ${fileLinkFromEvent.toString()};
			const state = { folder: { path: 'C:/project' }, previewOpen: true, selectors: ${JSON.stringify(selectors)} };
			const mobileUi = () => document.documentElement.classList.contains('hd-mobile');
			window.calls = []; window.errors = [];
			const api = async (url, request) => { calls.push(request.body); return {ok:true}; };
			const showView = (view) => calls.push({view});
			const toast = (message) => errors.push(message);
			${receiver}
			window.addEventListener('message', openWebviewFileLink);
		` });
		const frame = page.frames()[1];
		await frame.setContent('<a id="image" href="file:///C:/project/screen.png">선택 화면</a><a id="relative" href="images/screen.png">등록 화면</a><a id="code" href="src/main.ts#L12">코드</a><a id="external" href="https://example.com">웹</a>');
		await frame.addScriptTag({ content: `const parentOrigin = 'http://links.test'; ${hostHelper}
			window.addEventListener('click', hdHandleFileLink, true);
			window.extensionClicks = 0;
			document.addEventListener('click', (e) => { e.preventDefault(); extensionClicks++; });
		` });
		await frame.locator('#image').tap();
		await page.waitForFunction(() => calls.length === 2);
		assert.deepEqual(await page.evaluate(() => calls[0]), { command: 'vscode.open', args: [{ $file: 'C:/project/screen.png' }, { preview: false, viewColumn: 1 }] });
		assert.equal(await frame.evaluate(() => extensionClicks), 0, 'image must bypass text-only extension handler');
		await frame.locator('#relative').tap();
		await page.waitForFunction(() => calls.length === 4);
		assert.equal(await page.evaluate(() => calls[2].args[0].$file), 'C:/project/images/screen.png');
		await frame.locator('#external').tap();
		assert.equal(await frame.evaluate(() => extensionClicks), 1, 'ordinary web links retain extension handling');
		await page.evaluate(() => window.postMessage({ handide: 'open-file-link', href: 'C:/untrusted.png' }, location.origin));
		await page.waitForTimeout(100);
		assert.equal(await page.evaluate(() => calls.length), 4, 'untrusted sender must not open files');
		// Already-running servers use the layer's frame listener until their host module reloads.
		await frame.evaluate(() => window.removeEventListener('click', hdHandleFileLink, true));
		await page.addScriptTag({ content: `
			const bridgeCall = async () => true;
			const el = (tag, attributes) => Object.assign(document.createElement(tag), attributes);
			${frameClicks}
			installLinkDropPreview();
		` });
		await frame.locator('#image').tap();
		await page.waitForFunction(() => calls.length === 6);
		assert.equal(await page.evaluate(() => calls[4].args[0].$file), 'C:/project/screen.png', 'existing webviews work without server restart');
		await frame.locator('#code').tap();
		await page.waitForFunction(() => calls.length === 8);
		assert.deepEqual(await page.evaluate(() => calls[6].args[1].selection), { start: { line: 11, character: 0 }, end: { line: 11, character: 0 } });
		// Actual Codex output: a span, not <a>; a nested icon/text receives the tap.
		await frame.evaluate(() => {
			const reference = document.createElement('span');
			reference.setAttribute('role', 'button');
			reference.tabIndex = 0;
			reference.style.cursor = 'pointer';
			reference.setAttribute('data-file-reference', 'true');
			reference.setAttribute('data-prompt-link-href', '/C:/Users/jyang/cli-session-sidebar/check-output/ui/webkit-add.png');
			reference.innerHTML = '<span id="codex-file">선택 화면</span>';
			document.body.append(reference);
		});
		await frame.locator('#codex-file').tap();
		await page.waitForFunction(() => calls.length === 10);
		assert.equal(await page.evaluate(() => calls[8].args[0].$file), 'C:/Users/jyang/cli-session-sidebar/check-output/ui/webkit-add.png');
		await frame.evaluate(() => {
			const reference = document.querySelector('[data-file-reference]');
			reference.removeAttribute('data-prompt-link-href');
			reference.setAttribute('data-markdown-copy-text', 'C:/project/src/main.ts:42:3');
		});
		await frame.locator('#codex-file').tap();
		await page.waitForFunction(() => calls.length === 12);
		assert.deepEqual(await page.evaluate(() => calls[10].args[1].selection), { start: { line: 41, character: 2 }, end: { line: 41, character: 2 } });
		await frame.evaluate(() => window.addEventListener('click', hdHandleFileLink, true));
		await frame.locator('#codex-file').tap();
		await page.waitForFunction(() => calls.length === 14);
		assert.equal(await frame.evaluate(() => extensionClicks), 1, 'both host and existing-frame paths bypass the text-only opener');
		// Chat updates should inspect added subtrees, never rescan the full document.
		await page.evaluate(() => {
			window.fullFrameScans = 0;
			const query = document.querySelectorAll.bind(document);
			document.querySelectorAll = (selector) => { if (selector === 'iframe') fullFrameScans++; return query(selector); };
			for (let i = 0; i < 100; i++) document.body.append(document.createElement('span'));
		});
		await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
		assert.equal(await page.evaluate(() => fullFrameScans), 0, 'ordinary DOM mutations never scan all frames');
		assert.deepEqual(await page.evaluate(() => errors), []);
		console.log(`PASS ${engine.name()}: touch image/relative links open in editor, external links preserved, sender validated`);
	} finally { await browser.close(); }
}
