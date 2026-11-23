import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';

const mobile = readFileSync(new URL('../layer/mobile.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../layer/mobile.css', import.meta.url), 'utf8');
const boot = mobile.slice(mobile.indexOf('let startupTimer = 0;'), mobile.indexOf('function showView('));
for (const engine of [chromium, webkit]) {
	const browser = await engine.launch();
	try {
		const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
		await page.setContent('<html class="hd-mobile"><body><main id="workbench" style="width:390px;height:844px"><div id="editor" style="width:240px;height:844px"></div><aside id="ai" style="width:150px;height:844px"></aside></main></body></html>');
		await page.addStyleTag({ content: css });
		await page.addScriptTag({ content: `
			const state = { view: 'ai', viewRestored: false, selectors: { workbench: '#workbench', parts: { editor: '#editor', auxiliarybar: '#ai' } } };
			const VIEW_PARTS = { ai: ['auxiliarybar'], editor: ['editor'] };
			const visibleParts = () => Object.keys(state.selectors.parts).filter((part) => document.querySelector(state.selectors.parts[part]).getBoundingClientRect().width > 0);
			const t = () => 'Opening your workspace';
			const el = (tag, attributes, ...children) => { const node = document.createElement(tag); for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value); node.append(...children); return node; };
			${boot}
			startStartupScreen();
			window.testState = state;
		` });
		assert.equal(await page.locator('#hd-startup').isVisible(), true);
		const box = await page.locator('#hd-startup').boundingBox();
		assert.deepEqual({ width: box.width, height: box.height }, { width: 390, height: 844 });
		await page.waitForTimeout(200);
		assert.equal(await page.locator('#hd-startup').isVisible(), true, 'bridge not ready: never expose the desktop split');
		await page.evaluate(() => { testState.viewRestored = true; });
		await page.waitForTimeout(200);
		assert.equal(await page.locator('#hd-startup').isVisible(), true, 'saved view alone does not prove the layout is ready');
		await page.evaluate(() => { document.getElementById('editor').style.display = 'none'; document.getElementById('ai').style.width = '390px'; });
		await page.waitForFunction(() => !document.getElementById('hd-startup'));
		assert.equal(await page.evaluate(() => testState.startingLayout), false);
		console.log(`PASS ${engine.name()}: startup split covered, delayed bridge tolerated, saved full-width view revealed`);
	} finally { await browser.close(); }
}
