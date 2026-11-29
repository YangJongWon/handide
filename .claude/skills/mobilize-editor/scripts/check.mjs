#!/usr/bin/env node
// Automated check of the handide mobile layer against the installed editor.
//
//   npm run check                          # start a private proxy, test Pixel 7 + iPhone 14
//   npm run check -- --devices "Pixel 7"   # one device
//   npm run check -- --browser webkit --devices "iPhone 14" # WebKit, not a real iPhone
//   npm run check -- --mode builtin        # test the no-extension fallback
//   npm run check -- --editor <cli>        # a specific editor build
//   npm run check -- --pinned              # the web build handide serves now (default: the newest)
//   npm run check -- --server-commit <sha> # a specific web build
//   npm run check -- --record              # all passed: make the build checked here the one handide serves
//   npm run check -- --url http://host:port/?tkn=...   # an already running handide
//   npm run check -- --android [serial]    # real Chrome on an emulator / USB phone (adb reverse)
//
// Uses its own data dir and sample workspace under check-output/, so your
// handide profile, layer.config.json and projects are never touched.
// Writes check-output/report.json and one screenshot per step; exits 1 on failure.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { OUT, ROOT, SAMPLE, killTree, loadPlaywright, startProxy } from './lib/proxy.mjs';
import { grantTrust, trustDisabled } from './lib/trust.mjs';

const TYPED = '// 모바일 입력 확인 $1 ${literal} \\path';
const { chromium, webkit, devices: DEVICES, _android: android } = await loadPlaywright();
const BROWSERS = { chromium, webkit };

function parseArgs(argv) {
	// Default: the newest web build, since a check is how a new VS Code gets verified.
	const o = { devices: ['Pixel 7', 'iPhone 14'], browser: 'chromium', mode: 'extension', editor: undefined, url: undefined, android: false, serverCommit: 'latest', record: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--devices') o.devices = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
		else if (a === '--mode') o.mode = argv[++i];
		else if (a === '--browser') o.browser = argv[++i];
		else if (a === '--editor') o.editor = argv[++i];
		else if (a === '--url') o.url = argv[++i];
		else if (a === '--server-commit') o.serverCommit = argv[++i];
		else if (a === '--pinned') o.serverCommit = undefined;
		else if (a === '--record') o.record = true;
		else if (a === '--android') o.android = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
	}
	if (!Object.hasOwn(BROWSERS, o.browser)) throw new Error('--browser must be chromium or webkit');
	if (o.android && o.browser !== 'chromium') throw new Error('--android uses Chrome; omit --browser webkit');
	return o;
}

// ------------------------------------------------------------------ checks

/**
 * @param {{ name: string, open: () => Promise<{ page, close: () => Promise<void> }> }} target
 */
async function checkDevice(target, ctx) {
	const deviceName = target.name;
	const results = [];
	const shotDir = join(ctx.runDir ?? OUT, deviceName.replace(/\W+/g, '-'));
	mkdirSync(shotDir, { recursive: true });
	const record = (name, ok, detail = '', skipped = false) => {
		results.push({ device: deviceName, name, ok, detail, ...(skipped ? { skipped: true } : {}) });
		console.log(`${skipped ? 'SKIP' : ok ? 'PASS' : 'FAIL'}  ${deviceName.padEnd(10)} ${name.padEnd(22)} ${detail}`);
	};
	const step = async (name, fn) => {
		try {
			const r = await fn();
			record(name, r?.ok ?? true, r?.detail ?? '', r?.skipped ?? false);
			return r?.ok ?? true;
		} catch (err) {
			record(name, false, err.message.split('\n')[0]);
			return false;
		} finally {
			await page.screenshot({ path: join(shotDir, `${name.replace(/\W+/g, '-')}.png`) }).catch(() => {});
		}
	};

	const { page, close } = await target.open();
	// Emulated devices tap through Playwright; real Android taps the screen via adb.
	const tapAt = target.tapAt;
	const tap = async (locatorOrSelector, position) => {
		const loc = typeof locatorOrSelector === 'string' ? page.locator(locatorOrSelector).first() : locatorOrSelector;
		if (!tapAt) return loc.tap(position ? { position } : undefined);
		await loc.waitFor({ timeout: 30_000 });
		const b = await loc.boundingBox();
		if (!b) throw new Error('element has no box');
		await tapAt(page, b.x + (position ? position.x : b.width / 2), b.y + (position ? position.y : b.height / 2));
	};
	const errors = [];
	// Only the layer's own errors fail the check; the user's extensions can throw too.
	const otherErrors = [];
	page.on('pageerror', (e) => {
		const stack = e.stack ?? '';
		if (/__handide|mobile\.js/.test(stack) || !/https?:\/\//.test(stack)) errors.push(`${e.message} @ ${(/mobile\.js[^\s)]*/.exec(stack)?.[0] ?? stack.split('\n')[1]?.trim() ?? '')}`);
		else otherErrors.push(`${e.message} @ ${(/https?:\/\/[^\s)]+/.exec(stack)?.[0] ?? '').replace(/^https?:\/\/[^/]+/, '').slice(0, 80)}`);
	});
	// A handide-peer:// path alone does not make it the layer's: with other PCs in the
	// workspace, VS Code and extensions read them (settings, agent files) at startup, some
	// before the companion has registered that provider.
	// A workspace path containing "handide" is not evidence of a layer error.
	const aboutLayer = (text) => /\[handide\]|\/__handide\/|mobile\.js/.test(text);
	page.on('console', (m) => m.type() === 'error' && aboutLayer(m.text()) && errors.push(m.text()));
	const sel = JSON.parse(readFileSync(join(ROOT, 'layer/selectors.json'), 'utf8'));
	let vw = 0; // measured after load
	let apple = false;
	// Real visible height (the layer shims visualViewport.height / innerHeight).
	const viewportHeight = () =>
		page.evaluate(() => {
			const d = window.visualViewport && Object.getOwnPropertyDescriptor(Object.getPrototypeOf(visualViewport), 'height');
			return d ? d.get.call(visualViewport) : document.documentElement.clientHeight;
		});

	const box = (s) =>
		page.evaluate((s) => {
			const el = document.querySelector(s);
			if (!el) return null;
			const r = el.getBoundingClientRect();
			const shown = getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0;
			return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, shown };
		}, s);

	const shownPartsNow = () =>
		page.evaluate((parts) => {
			const out = {};
			for (const [name, s] of Object.entries(parts)) {
				const el = document.querySelector(s);
				const r = el?.getBoundingClientRect();
				if (r && r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none') out[name] = Math.round(r.width);
			}
			return out;
		}, sel.parts);

	// Created before the page loads: on a first-run server the file watcher can take
	// longer than the check waits, and a file missing from the tree fails the edit step.
	const slug = deviceName.replace(/\W+/g, '-').toLowerCase();
	const editName = `edit-${slug}.js`;
	const editFile = { name: editName, file: ctx.workspace ? join(ctx.workspace, editName) : null };
	if (editFile.file) writeFileSync(editFile.file, SAMPLE);
	// A sub folder the folder-change step opens through the drawer's folder picker.
	const subFolder = ctx.workspace ? { name: `sub-${slug}` } : null;
	if (subFolder) {
		mkdirSync(join(ctx.workspace, subFolder.name), { recursive: true });
		writeFileSync(join(ctx.workspace, subFolder.name, 'inside.txt'), 'hello\n');
	}

	await step('layer-injected', async () => {
		await page.goto(ctx.url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
		// Notices and keys are hidden at startup, so this container can have zero height.
		await page.waitForSelector('#hd-root', { state: 'attached', timeout: 120_000 });
		await page.waitForSelector('#hd-fab', { timeout: 120_000 });
		await page.waitForSelector(sel.workbench, { timeout: 120_000 });
		({ vw, apple } = await page.evaluate(() => ({ vw: innerWidth, apple: /iPhone|iPad|Macintosh/.test(navigator.userAgent) })));
		return { ok: true, detail: `viewport width ${vw}` };
	});

	// Before trust (companion off): VS Code may restore its side bars next to the editor.
	// Open both the way that happens, and expect the layer to close them again.
	await step('restricted-layout', async () => {
		await page.waitForTimeout(4000);
		// Every part that was ever laid out, sampled on each DOM change: the layer may close
		// them before the next frame.
		await page.evaluate((parts) => {
			window.__hdSeen = new Set();
			const sample = () => {
				if (!window.__hdSeen) return obs.disconnect();
				for (const [name, s] of Object.entries(parts)) {
					const r = document.querySelector(s)?.getBoundingClientRect();
					if (r && r.width > 0 && r.height > 0) window.__hdSeen.add(name);
				}
			};
			const obs = new MutationObserver(sample);
			obs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] });
			sample();
		}, sel.parts);
		const mod = apple ? 'Meta' : 'Control';
		// A trust prompt from a restored terminal is modal and would swallow the keys.
		if (await page.locator(sel.dialog).count()) await page.keyboard.press('Escape');
		await page.waitForTimeout(500);
		await tap(sel.parts.editor).catch(() => {}); // keys go to the workbench, not to a leftover focus
		await page.waitForTimeout(300);
		await page.keyboard.press(`${mod}+B`);
		await page.keyboard.press(`${mod}+Alt+B`);
		await page.waitForTimeout(1500);
		const opened = (await page.evaluate(() => [...window.__hdSeen])).join(', ');
		await page.waitForTimeout(5000);
		await page.evaluate(() => (window.__hdSeen = null));
		const parts = await shownPartsNow();
		const names = Object.keys(parts);
		const reproduced = /sidebar/.test(opened) && /auxiliarybar/.test(opened);
		return {
			ok: reproduced && names.length === 1 && names[0] === 'editor',
			detail: `seen: ${opened || 'nothing'}${reproduced ? '' : ' (side bars did not open: test not reproduced)'}; now: ${names.join(', ') || 'nothing'}`,
		};
	});

	await step('trust', async () => {
		if (await trustDisabled(page)) {
			await page.waitForTimeout(6000); // companion extension activation
			const restricted = await page.evaluate(() => !document.getElementById('hd-trust')?.hidden || /Restricted Mode/i.test(document.querySelector('.part.banner')?.textContent || ''));
			return { ok: !restricted, detail: `workspace trust off${restricted ? ', but still restricted' : ': no Restricted Mode'}` };
		}
		// The way a user does it: the layer's notice button must bring up the trust screen,
		// even from the AI drawer, which covers the editor area where that screen opens.
		let viaNotice = '';
		if (await page.locator('#hd-trust:not([hidden]) button').count()) {
			await page.keyboard.press(apple ? 'Meta+Alt+B' : 'Control+Alt+B'); // the secondary side bar, like an open AI drawer
			await page.waitForTimeout(800);
			await tap('#hd-trust button[data-i18n="trust.manage"]');
			await page.waitForTimeout(2500);
			const trustEditor = await box('.workspace-trust-editor');
			viaNotice = trustEditor?.shown && trustEditor.w >= vw * 0.95 ? 'notice opened the trust screen; ' : 'notice did NOT show the trust screen; ';
		}
		const how = await grantTrust(page);
		await page.waitForTimeout(6000); // companion extension activation
		const restricted = await page.evaluate(() => !document.getElementById('hd-trust')?.hidden);
		return { ok: !restricted && !viaNotice.includes('NOT'), detail: `${viaNotice}granted via ${how}${restricted ? ', still restricted' : ''}` };
	});

	await step('selectors', async () => {
		const wanted = { workbench: sel.workbench, banner: sel.banner, ...sel.parts };
		const missing = await page.evaluate((w) => Object.entries(w).filter(([, s]) => !document.querySelector(s)).map(([k]) => k), wanted);
		return { ok: missing.length === 0, detail: missing.length ? `missing: ${missing.join(', ')}` : `${Object.keys(wanted).length} found` };
	});

	const builtinMode = ctx.mode === 'builtin';
	const menuItems = ctx.menu ?? ['files', 'terminal', 'ai', 'quickOpen', 'palette', 'save', 'undo', 'redo'];
	const title = async () => (await page.locator('#hd-title-text').textContent()).trim();
	const drawerOpen = () => page.evaluate(() => document.documentElement.classList.contains('hd-drawer-open'));
	const keysShown = () => page.evaluate(() => document.getElementById('hd-root')?.dataset.keys === '1');
	// The menu sheet opens from the floating button, or from the accessory keys' ☰ while typing.
	const menu = async (item) => {
		await tap((await keysShown()) ? '#hd-keys [data-key="menu"]' : '#hd-fab');
		await page.waitForTimeout(600);
		await tap(`#hd-menu [data-item="${item}"]`);
	};
	const closeBar = () => tap('#hd-viewbar [data-act="back"]');
	// WebKit on Windows does not reliably inject macOS Meta chords. Use VS Code's
	// Quick Open line picker for setup; the accessory keys themselves remain UI-tested.
	const documentStart = async () => {
		await menu('quickOpen');
		await page.locator(sel.quickInputBox).fill(':1:1');
		await page.keyboard.press('Enter');
		await page.waitForTimeout(400);
	};
	// Accessory keys follow the soft keyboard. Emulation has none: shrink the viewport the
	// way a keyboard does. On a real phone, tapping the editor raises the real one.
	let fullViewport = null;
	const showKeyboard = async () => {
		if (!tapAt && !fullViewport) {
			fullViewport = page.viewportSize();
			await page.setViewportSize({ width: fullViewport.width, height: fullViewport.height - 330 });
		}
		await page.waitForFunction(() => document.getElementById('hd-root')?.dataset.keys === '1', null, { timeout: 10_000 });
	};
	const hideKeyboard = async () => {
		if (fullViewport) {
			await page.setViewportSize(fullViewport);
			fullViewport = null;
		} else if (await keysShown()) await tap('#hd-keys [data-key="hideKeyboard"]');
		await page.waitForTimeout(600);
	};
	const shownParts = async () => {
		const out = {};
		for (const [name, s] of Object.entries(sel.parts)) {
			const b = await box(s);
			if (b?.shown) out[name] = b;
		}
		return out;
	};
	const describe = (parts) => Object.entries(parts).map(([n, b]) => `${n} ${Math.round(b.w)}x${Math.round(b.h)}`).join(', ') || 'nothing';

	// Views, driven through the UI the way a user would: [check, menu item, how, parts that must be visible, content check]
	const content = {
		terminal: () => page.locator(`${sel.parts.panel} ${sel.check.terminal}`).count(),
	};
	// The code is the only screen; the terminal and AI are drawers over it.
	const views = [
		['view:editor', null, async () => {}, ['editor']],
		['view:terminal-drawer', 'terminal', () => menu('terminal'), ['editor', 'panel'], 'terminal'],
		['view:terminal-close', 'terminal', closeBar, ['editor']],
		['view:ai-drawer', 'ai', () => menu('ai'), ['auxiliarybar']],
		['view:ai-close', 'ai', closeBar, ['editor']],
	];
	for (const [name, item, how, want, contentKey] of views) {
		if (item && !menuItems.includes(item)) continue;
		await step(name, async () => {
			await how();
			await page.waitForTimeout(2500);
			const parts = await shownParts();
			const names = Object.keys(parts);
			const hasContent = contentKey ? (await content[contentKey]()) > 0 : true;
			let ok;
			const builtinPart = want[want.length - 1];
			if (builtinMode) ok = names.includes(builtinPart); // builtin: the area opens, no phone layout
			else {
				ok = want.length === names.length && want.every((p) => names.includes(p)) && want.every((p) => parts[p].w >= vw * 0.95);
				if (ok && want.length === 2) ok = parts.editor.bottom <= parts.panel.y + 1; // editor above the docked terminal
			}
			return { ok: ok && hasContent, detail: describe(parts) + (hasContent ? '' : ', expected view missing') };
		});
		if (name === 'view:terminal-drawer' && !builtinMode && ctx.workspace) {
			await step('terminal-paste', terminalPasteStep);
			await step('terminal-input', terminalInputStep);
		}
		if (name === 'view:ai-drawer' && !builtinMode) {
			await step('agents', agentsStep);
			await step('voice', voiceStep);
			await step('extensions-manager', extensionsManagerStep);
		}
	}

	// The terminal bar's paste button: the clipboard (a stand-in here) reaches the shell.
	// The pasted command writes a file, which is what gets checked: terminal text is drawn
	// on a canvas, not in the DOM.
	async function terminalPasteStep() {
		const marker = `paste-${slug}.txt`;
		const file = join(ctx.workspace, marker);
		await page.evaluate((text) => {
			Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => text, writeText: async () => {} } });
		}, `echo ok > ${marker}\r`);
		await tap('#hd-viewbar [data-act="pasteTerminal"]');
		for (let i = 0; i < 20 && !existsSync(file); i++) await page.waitForTimeout(500);
		await page.evaluate(() => delete navigator.clipboard); // back to the real one: VS Code writes to it later
		return { ok: existsSync(file), detail: existsSync(file) ? `${marker} written by the pasted command` : `${marker} not written` };
	}

	// The terminal's input box: a tap on the terminal puts the cursor in it, Enter adds a
	// line, and the send button runs it, Korean included, in the shell. Checked by the file
	// the command writes (Windows PowerShell writes UTF-16, other shells UTF-8).
	async function terminalInputStep() {
		const marker = `input-${slug}.txt`;
		const file = join(ctx.workspace, marker);
		await tap(`${sel.parts.panel} .xterm`);
		await page.waitForTimeout(500);
		const focused = await page.evaluate(() => document.activeElement?.id === 'hd-term-text');
		const box = page.locator('#hd-term-text');
		await box.fill(`echo 한글입력 > ${marker}`);
		await box.press('Enter'); // a new line in the box, not a run
		const multiline = (await box.inputValue()).endsWith('\n');
		await box.fill(`echo 한글입력 > ${marker}`);
		await tap('#hd-term-input .hd-term-send');
		for (let i = 0; i < 20 && !existsSync(file); i++) await page.waitForTimeout(500);
		await page.waitForTimeout(500);
		const raw = existsSync(file) ? readFileSync(file) : null;
		const text = raw ? (raw[0] === 0xff && raw[1] === 0xfe ? raw.toString('utf16le') : raw.toString('utf8')) : '';
		const korean = text.includes('한글입력');
		const cleared = (await box.inputValue()) === '';
		return {
			ok: focused && multiline && korean && cleared,
			detail: `${focused ? 'tap → input box' : 'tap did not reach the input box'}, ${raw ? (korean ? 'Korean reached the shell' : `file has "${text.trim()}"`) : `${marker} not written`}${cleared ? '' : ', box not emptied'}${multiline ? '' : ', Enter did not add a line'}`,
		};
	}

	// VS Code's Extensions view cannot leave the primary side bar, so the AI bar's list
	// has "확장 관리": the installed extensions, each opening its details page full screen.
	async function extensionsManagerStep() {
		const openAgents = async () => {
			await tap('#hd-viewbar [data-act="agents"]');
			await page.waitForSelector('#hd-agents:not([hidden]) .hd-agent', { timeout: 10_000 }).catch(() => {});
		};
		const listed = () => page.$$eval('#hd-agents [data-settings]', (els) => els.map((e) => e.getAttribute('data-settings')));
		await openAgents();
		// The eye in "Manage extensions": an extension hidden there leaves the agent list on
		// this phone, and comes back when shown again.
		let eye = 'no extension with views';
		const withViews = [...new Set(await listed())];
		if (withViews.length) {
			const id = withViews[0];
			await tap('#hd-agents [data-agent="manage"]');
			await page.locator(`#hd-agents [data-visible="${id}"]`).waitFor({ timeout: 10_000 });
			await tap(`#hd-agents [data-visible="${id}"]`);
			const pressed = await page.locator(`#hd-agents [data-visible="${id}"]`).getAttribute('aria-pressed');
			await tap('#hd-viewbar [data-act="agents"]'); // close
			await openAgents();
			const gone = !(await listed()).includes(id);
			await tap('#hd-agents [data-agent="manage"]');
			await page.locator(`#hd-agents [data-visible="${id}"]`).waitFor({ timeout: 10_000 });
			await tap(`#hd-agents [data-visible="${id}"]`);
			await tap('#hd-viewbar [data-act="agents"]');
			await openAgents();
			const back = (await listed()).includes(id);
			if (pressed !== 'false' || !gone || !back) return { ok: false, detail: `eye on ${id}: pressed ${pressed}, hidden from the list ${gone}, back ${back}` };
			eye = `${id} hidden from the list and back`;
		}
		await tap('#hd-agents [data-agent="manage"]');
		await page.waitForTimeout(1500);
		const installed = await page.locator('#hd-agents [data-extension]').count();
		let detail = `${installed} installed; ${eye}`;
		let ok = (await page.locator('#hd-agents [data-agent="install"]').count()) > 0; // no extensions: the install entry at least
		if (installed) {
			const id = await page.locator('#hd-agents [data-extension]').first().getAttribute('data-extension');
			await tap(`#hd-agents [data-extension="${id}"]`);
			await page.waitForTimeout(4000);
			const parts = await shownParts();
			const page_ = await page.locator(`${sel.parts.editor} ${sel.check.extensionEditor}`).count();
			ok = Object.keys(parts).join() === 'editor' && parts.editor.w >= vw * 0.95 && page_ > 0;
			detail += `; ${id}: ${describe(parts)}${page_ ? ', details page shown' : ', no details page'}`;
		}
		// Opening details leaves the AI view; an empty list leaves it open. Close the
		// picker first, then reopen AI only when needed for the following close check.
		if (await page.locator('#hd-agents:not([hidden])').count()) await tap('#hd-viewbar [data-act="agents"]');
		if (!(await shownParts()).auxiliarybar) await menu('ai');
		await page.waitForTimeout(2500);
		return { ok, detail };
	}

	// The AI bar's title lists the secondary side bar's agents (VS Code's tabs for them
	// are hidden); picking one shows it. Ends on VS Code's Chat for the voice step.
	async function agentsStep() {
		await tap('#hd-viewbar [data-act="agents"]');
		await page.waitForSelector('#hd-agents:not([hidden]) .hd-agent', { timeout: 10_000 }).catch(() => {});
		// The name, alone or on a line with its extension's settings icon.
		const names = await page.$$eval('#hd-agents .hd-agent > span, #hd-agents .hd-agent > .hd-agent-line > span', (els) => els.map((e) => e.textContent.trim()));
		if (!names.includes('Chat')) return { ok: false, detail: `agent list: ${names.join(', ') || 'empty'}` };
		// An extension from the primary side bar or the panel, when the machine has one: its
		// views are moved into the secondary side bar and shown there.
		let moved = 'no primary side bar extension installed';
		const movable = page.locator('#hd-agents [data-moved]').first();
		if (await movable.count()) {
			const want = (await movable.locator('span').first().textContent()).trim();
			await tap(`#hd-agents [data-agent="${await movable.getAttribute('data-agent')}"]`);
			await page.waitForTimeout(3000);
			const parts = Object.keys(await shownParts());
			const label = await page.evaluate((s) => document.querySelector(s)?.textContent.trim(), sel.partTitleLabels.auxiliarybar);
			const panes = await page.evaluate(() => [...document.querySelectorAll('.part.auxiliarybar .pane-header, .part.auxiliarybar .title-label')].map((e) => e.textContent.trim()).join(' | '));
			if (parts.join() !== 'auxiliarybar' || !panes.toLowerCase().includes(want.toLowerCase().split(' ')[0])) {
				return { ok: false, detail: `picked "${want}": parts ${parts.join(', ')}; side bar shows "${label}" / ${panes}` };
			}
			moved = `"${want}" shown`;
			await tap('#hd-viewbar [data-act="agents"]');
			await page.waitForSelector('#hd-agents:not([hidden]) .hd-agent', { timeout: 10_000 }).catch(() => {});
		}
		await tap('#hd-agents [data-agent="workbench.action.chat.open"]');
		await page.waitForTimeout(2500);
		const shown = await page.evaluate((s) => document.querySelector(s)?.textContent.trim(), sel.partTitleLabels.auxiliarybar);
		const bar = (await page.locator('#hd-viewbar .hd-agent-name').textContent())?.trim();
		const hasInput = (await page.locator(sel.chatInput).count()) > 0;
		return {
			ok: /chat/i.test(shown ?? '') && bar === shown && hasInput,
			detail: `${names.length} listed; ${moved}; then showing "${shown}", bar "${bar}"${hasInput ? '' : ', no chat input'}`,
		};
	}

	// Voice input in the AI bar. No microphone here: a stand-in recognizer "hears" one
	// phrase, which must land in the chat input.
	async function voiceStep() {
		const phrase = '음성으로 입력한 문장';
		await page.evaluate((text) => {
			window.SpeechRecognition = class {
				start() {
					setTimeout(() => {
						const result = Object.assign([{ transcript: text }], { isFinal: true });
						this.onresult?.({ resultIndex: 0, results: [result] });
						setTimeout(() => this.onend?.(), 300);
					}, 500);
				}
				stop() {
					this.onend?.();
				}
			};
		}, phrase);
		await tap('#hd-viewbar [data-act="voice"]');
		await page.waitForTimeout(200);
		const listening = await page.evaluate(() => !document.getElementById('hd-voice').hidden && !!document.querySelector('#hd-viewbar .hd-listening'));
		await page.waitForTimeout(1500);
		const text = await page.evaluate(() => (document.querySelector('.part.auxiliarybar .interactive-input-editor .view-lines')?.textContent ?? '').replace(/\u00a0/g, ' ')); // the editor renders spaces as nbsp
		const stopped = await page.evaluate(() => document.getElementById('hd-voice').hidden);
		await page.evaluate(() => delete window.SpeechRecognition);
		return {
			ok: listening && text.includes(phrase) && stopped,
			detail: `${listening ? 'listening shown' : 'no listening state'}; chat input "${text.trim().slice(0, 40)}"; ${stopped ? 'stopped' : 'still listening'}`,
		};
	}

	await step('drawer', async () => {
		await menu('files');
		await page.waitForTimeout(2500);
		if (!(await drawerOpen())) return { ok: false, detail: 'drawer did not open' };
		const row = page.locator('#hd-drawer .hd-row', { hasText: editFile.name }).first();
		if (!(await row.count())) return { ok: false, detail: `${editFile.name} not in the tree` };
		if (builtinMode) {
			await tap('#hd-scrim', { x: vw - 10, y: 300 });
			return { ok: true, detail: 'tree shown (opening files needs the companion extension)' };
		}
		await tap(row);
		await page.waitForTimeout(2500);
		const t = await title();
		const stillOpen = await drawerOpen();
		return { ok: t === editFile.name && !stillOpen, detail: `title "${t}", drawer ${stillOpen ? 'still open' : 'closed'}` };
	});

	await step('swipe', async () => {
		if (!target.swipe) return { skipped: true, detail: 'native swipe injection unavailable for this browser; verify on a real device' };
		const h = Math.round(await viewportHeight());
		await target.swipe(page, 4, h / 2, 230, h / 2);
		await page.waitForTimeout(900);
		const opened = await drawerOpen();
		await target.swipe(page, 280, h / 2, 40, h / 2);
		await page.waitForTimeout(900);
		const closed = !(await drawerOpen());
		// A swipe used to leave VS Code's gesture handler thinking a finger was down,
		// after which no tap worked: taps must still work now.
		await menu('files');
		await page.waitForTimeout(900);
		const tapOpens = await drawerOpen();
		await tap('#hd-scrim', { x: vw - 10, y: 300 });
		await page.waitForTimeout(900);
		const tapCloses = !(await drawerOpen());
		// The AI drawer from the right edge, closed again from the left edge.
		const view = () => page.evaluate(() => document.documentElement.dataset.hdView);
		await target.swipe(page, vw - 4, h / 2, vw - 230, h / 2);
		await page.waitForTimeout(1500);
		const aiOpens = (await view()) === 'ai';
		await target.swipe(page, 4, h / 2, 230, h / 2);
		await page.waitForTimeout(1500);
		const aiCloses = (await view()) === 'editor' && !(await drawerOpen());
		return {
			ok: opened && closed && tapOpens && tapCloses && aiOpens && aiCloses,
			detail: `left edge opens files ${opened}, swipe closes ${closed}, tap after swipe opens ${tapOpens}, scrim closes ${tapCloses}, right edge opens AI ${aiOpens}, left edge closes it ${aiCloses}`,
		};
	});

	await step('bars-layout', async () => {
		// Full screen: the workbench fills the visible area, the floating button sits inside it.
		const wb = await box(sel.workbench);
		const fab = await box('#hd-fab');
		const viewportH = Math.round(await viewportHeight());
		const fabInside = fab?.shown && fab.x >= 0 && fab.x + fab.w <= vw + 1 && fab.y >= wb?.y && fab.bottom <= viewportH;
		const ok = wb && Math.abs(wb.y) <= 1 && Math.abs(wb.bottom - viewportH) <= 2 && fabInside;
		return { ok, detail: `workbench ${Math.round(wb?.y)}-${Math.round(wb?.bottom)} of ${viewportH}, button ${fab?.shown ? `at ${Math.round(fab.x)},${Math.round(fab.y)}` : 'hidden'}` };
	});

	await step('theme-sync', async () => {
		const colors = await page.evaluate(() => ({
			fg: document.documentElement.style.getPropertyValue('--vscode-foreground'),
			bg: getComputedStyle(document.getElementById('hd-menu')).backgroundColor,
		}));
		return { ok: !!colors.fg, detail: `bg ${colors.bg}` };
	});

	await step('edit-korean', async () => {
		// A fresh file per device: never rewrite a file the editor may hold unsaved
		// (that makes autosave stop on a conflict), and never let one device's edit
		// satisfy another device's check.
		const { name, file } = editFile;
		if (builtinMode) {
			await menu('quickOpen');
			await page.waitForTimeout(800);
			await page.keyboard.type(name);
			await page.waitForTimeout(800);
			await page.keyboard.press('Enter');
			await page.waitForTimeout(1500);
		} else if ((await title()) !== name) {
			await menu('files');
			await page.waitForTimeout(1500);
			await tap(page.locator('#hd-drawer .hd-row', { hasText: name }).first());
			await page.waitForTimeout(1500);
		}
		await tap(page.locator(sel.check.editorLine).first(), { x: 4, y: 4 });
		await showKeyboard();
		// A tap can land after the first character; jump to the document start
		// (VS Code uses Mac bindings on Apple devices).
		await documentStart();
		await tap('#hd-keys [data-key="input"]');
		await page.fill('#hd-sheet textarea', TYPED + '\n');
		await tap('#hd-sheet button[type="submit"]');
		await page.waitForTimeout(3500); // files.autoSaveDelay 1500
		const disk = readFileSync(file, 'utf8');
		if (disk.startsWith(TYPED)) return { ok: true, detail: 'saved to disk' };
		const why = await page.evaluate(() => ({ paste: document.documentElement.dataset.hdLastPaste ?? 'no paste', active: document.activeElement?.className, sheet: !document.getElementById('hd-sheet')?.hidden }));
		return { ok: false, detail: `disk unchanged; last paste: ${why.paste}; active: ${why.active}; sheet open: ${why.sheet}` };
	});

	await step('accessory-keys', async () => {
		const cursorY = async () => (await box(sel.check.cursor))?.y;
		// Start from the top so ↓ always has somewhere to go (narrow editors wrap a lot).
		await documentStart();
		await tap(page.locator(sel.check.editorLine).first(), { x: 4, y: 4 });
		await page.waitForTimeout(300);
		const before = await cursorY();
		const shown = await keysShown();
		if (shown) {
			await tap('#hd-keys [data-key="down"]');
			await tap('#hd-keys [data-key="down"]');
		}
		await page.waitForTimeout(400);
		const after = await cursorY();
		await hideKeyboard();
		const keysGone = !(await keysShown());
		return {
			ok: shown && before != null && after > before && keysGone,
			detail: `keys ${shown ? 'shown' : 'not shown'} with the keyboard, cursor y ${Math.round(before)} → ${Math.round(after)}, ${keysGone ? 'hidden' : 'still shown'} without it`,
		};
	});

	await step('palette-fits', async () => {
		await menu('palette');
		await page.waitForTimeout(1000);
		const q = await box(sel.quickInput);
		await page.keyboard.press('Escape');
		await page.waitForTimeout(400);
		if (!q?.shown) return { ok: false, detail: 'command palette did not open' };
		return { ok: q.x >= 0 && q.x + q.w <= vw + 1, detail: `x ${Math.round(q.x)}, width ${Math.round(q.w)} of ${vw}` };
	});

	// The drawer's new file / new folder buttons: the name prompt (a browser dialog) is
	// answered here; the folder appears in the tree, the file on disk and in the editor.
	if (!builtinMode && ctx.workspace) {
		await step('new-file', async () => {
			const dirName = `made-${slug}`;
			const fileName = `new-${slug}.txt`;
			const answer = (text) => page.once('dialog', (d) => d.accept(text));
			await menu('files');
			await page.waitForTimeout(1500);
			answer(dirName);
			await tap('#hd-drawer-head [data-act="newFolder"]');
			await page.waitForTimeout(2000);
			const dirShown = (await page.locator('#hd-drawer .hd-row', { hasText: dirName }).count()) > 0;
			answer(fileName);
			await tap('#hd-drawer-head [data-act="newFile"]');
			await page.waitForTimeout(3000);
			const onDisk = existsSync(join(ctx.workspace, dirName, fileName));
			const t = await title();
			return {
				ok: dirShown && onDisk && t === fileName,
				detail: `folder ${dirShown ? 'in the tree' : 'missing'}; ${dirName}/${fileName} ${onDisk ? 'on disk' : 'missing'}; title "${t}"`,
			};
		});
	}

	// Find in the drawer: a file deep in a folder by part of its name opens; a folder found
	// opens in the tree down to it.
	if (!builtinMode && ctx.workspace) {
		await step('drawer-find', async () => {
			const deep = join(ctx.workspace, `find-${slug}`, 'inner');
			mkdirSync(deep, { recursive: true });
			const name = `needle-${slug}.txt`;
			writeFileSync(join(deep, name), 'found\n');
			await menu('files');
			await page.waitForTimeout(1000);
			const box = page.locator('#hd-drawer-find input');
			await box.fill(`needle-${slug}`);
			await page.locator('#hd-drawer .hd-find-row').first().waitFor({ timeout: 10_000 }).catch(() => {});
			const fileRows = await page.$$eval('#hd-drawer .hd-find-row', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
			// A path, as typed or still being typed: that file.
			await box.fill(`find-${slug}/inner/needle`);
			await page.locator('#hd-drawer .hd-find-row').first().waitFor({ timeout: 10_000 }).catch(() => {});
			const byPath = await page.$$eval('#hd-drawer .hd-find-row', (els) => els.map((e) => e.dataset.find));
			await tap('#hd-drawer .hd-find-row');
			await page.waitForTimeout(2500);
			const opened = (await title()) === name;
			await menu('files');
			await page.waitForTimeout(1000);
			await box.fill('inner');
			await page.locator('#hd-drawer .hd-find-row').first().waitFor({ timeout: 10_000 }).catch(() => {});
			await tap(page.locator('#hd-drawer .hd-find-row', { hasText: `find-${slug}` }).first());
			await page.waitForTimeout(1500);
			const revealed = (await page.evaluate((want) => [...document.querySelectorAll('#hd-drawer .hd-row[data-path]')].some((r) => r.dataset.path.toLowerCase() === want.toLowerCase()), deep)) && (await box.inputValue()) === ''; // the drive letter's case may differ
			const drawerText = await page.evaluate(() => [...document.querySelectorAll('#hd-drawer .hd-row')].map((r) => `${r.textContent.trim()}=${r.dataset.path || r.dataset.find || ''}`).join(' | ').slice(0, 400) + ` q="${document.querySelector('#hd-drawer-find input')?.value}" hidden=${document.getElementById('hd-drawer')?.hidden}`);
			await tap('#hd-drawer .hd-icon-btn:has(.codicon-close)').catch(() => {});
			await page.waitForTimeout(500);
			return {
				ok: fileRows.length === 1 && fileRows[0].includes(name) && fileRows[0].includes('inner') && byPath.length === 1 && byPath[0].endsWith(name) && opened && revealed,
				detail: `found ${JSON.stringify(fileRows)}; by path ${JSON.stringify(byPath)}; ${opened ? 'opened' : 'not opened'}; folder ${revealed ? 'opened in the tree' : `not shown in the tree [${drawerText}] want ${deep}`}`,
			};
		});
	}

	// A long-pressed file in the drawer: to the phone (an .apk with Android's install type),
	// share, link; an .ipa also gets an iOS install link (HTTPS only: over plain http the
	// phone says so).
	if (!builtinMode && ctx.workspace) {
		await step('file-actions', async () => {
			const apk = `app-${slug}.apk`;
			const ipa = `app-${slug}.ipa`;
			writeFileSync(join(ctx.workspace, apk), `fake apk ${slug}`);
			writeFileSync(join(ctx.workspace, ipa), readFileSync(join(ROOT, 'scripts', 'fixtures', 'test-app.ipa')));
			const longPress = (name) =>
				page.evaluate(async (name) => {
					const row = [...document.querySelectorAll('#hd-drawer .hd-row')].find((r) => r.textContent.trim().endsWith(name));
					if (!row) return false;
					const r = row.getBoundingClientRect();
					const at = { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: r.left + 40, clientY: r.top + r.height / 2, bubbles: true };
					row.dispatchEvent(new PointerEvent('pointerdown', at));
					await new Promise((ok) => setTimeout(ok, 700));
					row.dispatchEvent(new PointerEvent('pointerup', at));
					return true;
				}, name);
			await menu('files');
			await page.waitForTimeout(1000);
			await tap('#hd-drawer .hd-icon-btn:has(.codicon-refresh)'); // the files made just now
			await page.locator('#hd-drawer .hd-row', { hasText: ipa }).waitFor({ timeout: 10_000 }).catch(() => {});
			const found = await longPress(apk);
			await page.locator('#hd-notice[data-file]').waitFor({ timeout: 5000 }).catch(() => {});
			const apkActs = await page.$$eval('#hd-notice[data-file] [data-file-act]', (els) => els.map((e) => e.dataset.fileAct));
			const dl = await page.evaluate(async (path) => {
				const r = await fetch(`/__handide/download?path=${encodeURIComponent(path)}`);
				return { status: r.status, type: r.headers.get('content-type'), body: await r.text() };
			}, join(ctx.workspace, apk));
			await page.evaluate(() => document.getElementById('hd-notice')?.remove());
			await longPress(ipa);
			await page.locator('#hd-notice[data-file]').waitFor({ timeout: 5000 }).catch(() => {});
			const ipaActs = await page.$$eval('#hd-notice[data-file] [data-file-act]', (els) => els.map((e) => e.dataset.fileAct));
			await tap('#hd-notice [data-file-act="ios"]').catch(() => {});
			await page.waitForTimeout(1500);
			const iosShown = await page.evaluate(() => {
				const notice = document.querySelector('#hd-notice[data-share]');
				if (notice) return `link: ${notice.querySelector('.hd-share-app')?.textContent || ''}`;
				return `toast: ${document.getElementById('hd-toast')?.textContent || ''}`;
			});
			await page.evaluate(() => document.getElementById('hd-notice')?.remove());
			await tap('#hd-drawer .hd-icon-btn:has(.codicon-close)').catch(() => {}); // as the steps before left it
			await page.waitForTimeout(500);
			const actsOk = JSON.stringify(apkActs) === JSON.stringify(['download', 'share', 'link']) && JSON.stringify(ipaActs) === JSON.stringify(['download', 'share', 'link', 'ios']);
			const dlOk = dl.status === 200 && dl.type === 'application/vnd.android.package-archive' && dl.body === `fake apk ${slug}`;
			const iosOk = /테스트 앱 · 1\.2\.3/.test(iosShown) || /HTTPS/.test(iosShown);
			return {
				ok: found && actsOk && dlOk && iosOk,
				detail: `apk: ${apkActs.join(', ') || 'no actions'}; download ${dl.status} ${dl.type}; ipa: ${ipaActs.join(', ')}; iOS ${iosShown.slice(0, 80)}`,
			};
		});
	}

	// The attach button takes any file, not only images: an Arduino sketch is saved under
	// .handide/uploads and put straight into the agent's input as a file, with Copy on the
	// alert. An extension agent's input sits in a webview; one with a text box is shown
	// first when this machine has it. The gallery lists the file and opens it in the editor.
	if (!builtinMode && ctx.workspace) {
		await step('attach-file', async () => {
			// The text box in the webview on screen, as the layer finds it (layer/mobile.js: webviewInput).
			const webviewField = () =>
				page.evaluate(() => {
					for (const host of document.querySelectorAll('iframe[src*="/webview/browser/pre/"]')) {
						const r = host.getBoundingClientRect();
						if (r.width < 40 || r.height < 40 || getComputedStyle(host).visibility === 'hidden') continue;
						const docs = [];
						try {
							docs.push(host.contentDocument, ...[...host.contentDocument.querySelectorAll('iframe')].map((f) => f.contentDocument));
						} catch {}
						for (const d of docs.filter(Boolean)) {
							const f = [...d.querySelectorAll('textarea, [contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable=""]')].filter((x) => x.getBoundingClientRect().width > 40).pop();
							if (f) return { text: f.tagName === 'TEXTAREA' ? f.value : f.textContent };
						}
					}
					return null;
				});
			let agent = 'none with a text box';
			await menu('ai');
			await page.waitForTimeout(1500);
			await tap('#hd-viewbar [data-act="agents"]');
			await page.waitForSelector('#hd-agents:not([hidden]) .hd-agent', { timeout: 10_000 }).catch(() => {});
			const candidates = await page.$$eval('#hd-agents [data-agent]', (els) => els.filter((e) => e.querySelector('[data-settings]')).map((e) => [e.getAttribute('data-agent'), e.textContent.trim()]));
			await tap('#hd-viewbar [data-act="agents"]');
			for (const [id, name] of candidates.slice(0, 4)) {
				await tap('#hd-viewbar [data-act="agents"]');
				await page.waitForSelector('#hd-agents:not([hidden]) .hd-agent', { timeout: 10_000 }).catch(() => {});
				await tap(`#hd-agents [data-agent="${id}"]`, { x: 16, y: 14 }); // the name's side: the settings gear sits after the name
				await page.waitForTimeout(1500);
				if (!(await shownParts()).auxiliarybar) await menu('ai');
				let field = null;
				for (let i = 0; i < 16 && !field; i++) {
					await page.waitForTimeout(500);
					field = await webviewField();
				}
				if (field) {
					agent = name;
					break;
				}
			}
			const name = `sketch-${slug}.ino`;
			const body = `void setup() {}\nvoid loop() {} // ${slug}\n`;
			const accept = await page.locator('#hd-file-input').getAttribute('accept');
			await page.locator('#hd-file-input').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(body) });
			const dir = join(ctx.workspace, '.handide', 'uploads');
			let saved = null;
			for (let i = 0; i < 20 && !saved; i++) {
				await page.waitForTimeout(500);
				saved = existsSync(dir) ? readdirSync(dir).find((f) => f.endsWith(`-${name}`)) : null;
			}
			const same = saved && readFileSync(join(dir, saved), 'utf8') === body;
			await page.waitForTimeout(800);
			const field = await webviewField();
			const chat = await page.evaluate(() => [...document.querySelectorAll('textarea, [contenteditable]')].map((e) => e.value ?? e.textContent).join(' '));
			const inserted = !!saved && ((field?.text || '') + chat).includes(saved);
			const copyButton = (await page.locator('#hd-upload .hd-alert-btn').count()) > 0;
			// The gallery: the file is listed with its name, and opens in the editor.
			if (!(await shownParts()).auxiliarybar) await menu('ai');
			await page.waitForTimeout(1000);
			await tap('#hd-viewbar [data-act="gallery"]').catch(() => {});
			const tile = page.locator(`#hd-gallery .hd-gallery-tile[data-name="${saved}"]`);
			await tile.waitFor({ timeout: 10_000 }).catch(() => {});
			const listed = (await tile.locator('.hd-gallery-file').count()) > 0;
			let opened = false;
			if (listed) {
				await tap(tile.locator('.hd-gallery-pick'));
				await page.waitForTimeout(500);
				await tap('#hd-gallery [data-gallery-act="open"]');
				await page.waitForTimeout(2500);
				opened = (await title()) === saved;
			} else await page.evaluate(() => document.querySelector('#hd-gallery .hd-gallery-head .hd-icon-btn')?.click());
			const lastInsert = await page.evaluate(() => document.documentElement.dataset.hdLastInsert || 'none');
			const intoAgent = (agent === 'none with a text box' ? 'no webview agent with a text box here' : inserted ? `put into ${agent}'s input` : `not put into ${agent}'s input (${lastInsert})`);
			return {
				ok: accept == null && !!saved && same && (agent === 'none with a text box' || (inserted && copyButton)) && listed && opened,
				detail: `accept ${accept ?? 'any'}; ${saved ? `saved ${saved}${same ? '' : ' (content differs)'}` : 'not saved'}; ${intoAgent}${copyButton ? ', Copy on the alert' : ''}; gallery ${listed ? 'lists it' : 'does not list it'}${opened ? ', opens it in the editor' : ''}`,
			};
		});
	}

	// The uploads, several at once: pick two, copy their paths, hand them to the share sheet,
	// make a link (opened here without the token: the file comes back), delete the two,
	// then delete all. navigator.share and the clipboard are stood in for.
	if (!builtinMode && ctx.workspace) {
		await step('gallery-multi', async () => {
			const dir = join(ctx.workspace, '.handide', 'uploads');
			const names = [`a-${slug}.txt`, `b-${slug}.log`, `c-${slug}.ino`];
			for (const n of names) {
				await page.locator('#hd-file-input').setInputFiles({ name: n, mimeType: 'text/plain', buffer: Buffer.from(`content of ${n}\n`) });
				for (let i = 0; i < 20 && !(existsSync(dir) && readdirSync(dir).some((f) => f.endsWith(`-${n}`))); i++) await page.waitForTimeout(300);
				await page.waitForTimeout(1200); // the upload alert, before the next one
			}
			const saved = names.map((n) => readdirSync(dir).find((f) => f.endsWith(`-${n}`)));
			await page.evaluate(() => {
				window.__hdCopied = '';
				window.__hdShared = null;
				Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => void (window.__hdCopied = text), readText: async () => '' } });
				navigator.canShare = () => true;
				navigator.share = async (data) => void (window.__hdShared = (data.files || []).map((f) => f.name));
			});
			if (!(await shownParts()).auxiliarybar) await menu('ai');
			await page.waitForTimeout(800);
			await tap('#hd-viewbar [data-act="gallery"]');
			await page.locator('#hd-gallery [data-gallery-head="select"]').waitFor({ timeout: 10_000 });
			// Search, sort, a favorite (first, and alone under favorites only), a rename.
			const order = async () => (await page.$$eval('#hd-gallery .hd-gallery-tile', (els) => els.map((e) => e.dataset.name))).filter((f) => saved.includes(f));
			await page.locator('#hd-gallery .hd-gallery-search').fill(`c-${slug}`);
			await page.waitForTimeout(300);
			const searched = await order();
			await page.locator('#hd-gallery .hd-gallery-search').fill('');
			await page.locator('#hd-gallery .hd-gallery-sort').selectOption('name');
			await page.waitForTimeout(300);
			const byName = await order();
			await page.locator('#hd-gallery .hd-gallery-sort').selectOption('new');
			await page.waitForTimeout(300);
			const byNew = await order();
			// The star at a tile's top right: on for a, on and off again for b.
			await tap(`#hd-gallery .hd-gallery-tile[data-name="${saved[0]}"] .hd-gallery-fav`);
			await page.waitForTimeout(800);
			await tap(`#hd-gallery .hd-gallery-tile[data-name="${saved[1]}"] .hd-gallery-fav`);
			await page.waitForTimeout(800);
			await tap(`#hd-gallery .hd-gallery-tile[data-name="${saved[1]}"] .hd-gallery-fav`);
			await page.waitForTimeout(800);
			const offAgain = (await page.locator(`#hd-gallery .hd-gallery-tile[data-name="${saved[1]}"] .hd-gallery-fav.on`).count()) === 0 && !readFileSync(join(dir, '.favorites.json'), 'utf8').includes(saved[1]);
			const favFirst = (await order())[0] === saved[0] && (await page.locator(`#hd-gallery .hd-gallery-tile[data-name="${saved[0]}"] .hd-gallery-fav.on`).count()) > 0 && offAgain;
			const favOnDisk = existsSync(join(dir, '.favorites.json')) && readFileSync(join(dir, '.favorites.json'), 'utf8').includes(saved[0]);
			await tap('#hd-gallery .hd-gallery-favonly');
			await page.waitForTimeout(300);
			const favOnly = await page.$$eval('#hd-gallery .hd-gallery-tile', (els) => els.map((e) => e.dataset.name));
			await tap('#hd-gallery .hd-gallery-favonly');
			await tap(`#hd-gallery .hd-gallery-tile[data-name="${saved[2]}"] .hd-gallery-pick`);
			page.once('dialog', (d) => d.accept(`renamed-${slug}.ino`));
			await tap('#hd-gallery [data-gallery-act="rename"]');
			let renamed = null;
			for (let i = 0; i < 20 && !renamed; i++) {
				await page.waitForTimeout(300);
				renamed = readdirSync(dir).find((f) => f.endsWith(`-renamed-${slug}.ino`)) || null;
			}
			const renameOk = !!renamed && !readdirSync(dir).includes(saved[2]) && renamed.slice(0, 24) === saved[2].slice(0, 24);
			await page.evaluate(() => document.querySelector('#hd-gallery .hd-gallery-view-head .hd-icon-btn')?.click());
			if (renamed) saved[2] = renamed;
			const toolsOk =
				searched.length === 1 &&
				searched[0].endsWith(`c-${slug}.ino`) &&
				JSON.stringify(byName) === JSON.stringify([...byName].sort((a, b) => a.replace(/^.*?Z-/, '').localeCompare(b.replace(/^.*?Z-/, '')))) &&
				byNew[0].endsWith(`c-${slug}.ino`) &&
				favFirst &&
				favOnDisk &&
				favOnly.length === 1 &&
				favOnly[0] === saved[0] &&
				renameOk;
			const toolsDetail = `search ${searched.length === 1 ? 'finds one' : JSON.stringify(searched)}; name order ${byName.map((f) => f.replace(/^.*?Z-/, '')).join(',')}; newest ${byNew[0]?.replace(/^.*?Z-/, '')}; star ${favFirst ? 'on a: first, filled; on and off b' : 'did not work'}${favOnDisk ? ', on the PC' : ', not saved'}; favorites only ${favOnly.length}; rename ${renameOk ? 'kept the stamp' : renamed || 'failed'}`;
			await tap('#hd-gallery [data-gallery-head="select"]');
			for (const f of saved.slice(0, 2)) await tap(`#hd-gallery .hd-gallery-tile[data-name="${f}"] .hd-gallery-pick`);
			const head = (await page.locator('#hd-gallery .hd-gallery-head strong').innerText()).trim();
			await tap('#hd-gallery [data-gallery-bar="copy"]');
			await page.waitForTimeout(300);
			const copied = await page.evaluate(() => window.__hdCopied);
			await page.waitForTimeout(1500); // the files read ahead for the share sheet
			await tap('#hd-gallery [data-gallery-bar="share"]');
			await page.waitForTimeout(800);
			const shared = await page.evaluate(() => window.__hdShared);
			await tap('#hd-gallery [data-gallery-bar="link"]');
			await page.locator('#hd-notice[data-share] svg').waitFor({ timeout: 10_000 });
			const url = (await page.locator('#hd-notice[data-share] .hd-share-url').innerText()).trim();
			const list = await fetch(url).then((r) => r.text()).catch((e) => `error ${e.message}`);
			const first = await fetch(`${url}0`).then((r) => r.text()).catch((e) => `error ${e.message}`);
			await page.evaluate(() => document.getElementById('hd-notice')?.remove());
			page.once('dialog', (d) => d.accept());
			await tap('#hd-gallery [data-gallery-bar="delete"]');
			await page.waitForTimeout(2000);
			const left = readdirSync(dir);
			const twoGone = !left.includes(saved[0]) && !left.includes(saved[1]) && left.includes(saved[2]);
			page.once('dialog', (d) => d.accept());
			await tap('#hd-gallery [data-gallery-head="deleteAll"]');
			await page.waitForTimeout(2500);
			const allGone = readdirSync(dir).filter((f) => !f.startsWith('.')).length === 0;
			await page.evaluate(() => document.querySelector('#hd-gallery [data-gallery-head="close"]')?.click());
			await page.evaluate(() => delete navigator.clipboard).catch(() => {});
			const sharedOk = JSON.stringify((shared || []).slice().sort()) === JSON.stringify(names.slice(0, 2).sort());
			const linkOk = list.includes(names[0]) && list.includes(names[1]) && [0, 1].some((k) => first === `content of ${names[k]}\n`);
			return {
				ok: toolsOk && /2/.test(head) && saved.slice(0, 2).every((f) => copied.includes(f)) && sharedOk && linkOk && twoGone && allGone,
				detail: `${toolsDetail}; head "${head}"; copied ${saved.slice(0, 2).every((f) => copied.includes(f)) ? 'both paths' : `"${copied.slice(0, 60)}"`}; shared ${JSON.stringify(shared)}; link ${linkOk ? 'lists both, serves the file without the token' : `"${list.slice(0, 60)}" / "${first.slice(0, 40)}"`}; delete two ${twoGone}; delete all ${allGone}`,
			};
		});
	}

	if (!builtinMode && subFolder) {
		await step('folder-change', async () => {
			await menu('files');
			await page.waitForTimeout(1500);
			await tap('#hd-drawer-head [data-act="changeFolder"]'); // the picker starts at the parent of the open folder (data-act: language-neutral)
			await page.waitForTimeout(1200);
			await tap(page.locator('#hd-drawer .hd-row', { hasText: 'workspace' }).first());
			await page.waitForTimeout(1200);
			await tap(page.locator('#hd-drawer .hd-row', { hasText: subFolder.name }).first());
			await page.waitForTimeout(1200);
			await Promise.all([page.waitForNavigation({ timeout: 60_000 }), tap('.hd-picker-actions .hd-primary')]);
			await page.waitForSelector('#hd-fab', { timeout: 120_000 });
			await page.waitForSelector(sel.workbench, { timeout: 120_000 });
			await grantTrust(page); // a newly opened folder asks for trust again
			await page.waitForTimeout(5000);
			await menu('files');
			await page.waitForTimeout(2500);
			const folder = await page.locator('.hd-drawer-title strong').innerText();
			const hasFile = (await page.locator('#hd-drawer .hd-row', { hasText: 'inside.txt' }).count()) > 0;
			return { ok: folder === subFolder.name && hasFile, detail: `drawer shows "${folder}"${hasFile ? ' with its file' : ''}` };
		});
	}

	// A localhost page in the preview, then its close button: the code view again. Closing
	// blanks the frame first (origin "null"); telling it it was hidden then threw and left
	// the closed preview on screen (seen with handremote, 2026-11-29).
	await step('preview-close', async () => {
		const app = http.createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>preview check</title><p>preview check page'));
		await new Promise((r) => app.listen(0, '127.0.0.1', r));
		try {
			const port = app.address().port;
			if (await page.evaluate(() => document.documentElement.classList.contains('hd-drawer-open'))) await tap('#hd-drawer .hd-icon-btn:has(.codicon-close)'); // the step before left it open
			await page.waitForTimeout(500);
			await page.evaluate((port) => window.open(`${location.origin}/__handide/port/${port}/`), port);
			await page.locator('#hd-preview:not([hidden])').waitFor({ timeout: 10_000 });
			const shown = await page.frameLocator('#hd-preview iframe').locator('p').innerText({ timeout: 10_000 }).catch(() => '');
			await tap('#hd-preview .hd-preview-bar button[aria-label="Close"]');
			await page.waitForTimeout(800);
			const closed = await page.locator('#hd-preview').isHidden();
			return { ok: shown === 'preview check page' && closed, detail: `preview ${shown ? 'shown' : 'empty'}; close ${closed ? 'hides it' : 'left it on screen'}` };
		} finally {
			app.close();
		}
	});

	await step('no-layer-errors', async () => ({
		ok: errors.length === 0,
		detail: (errors.length ? errors.slice(0, 2).join(' | ') : otherErrors.length ? `not the layer: ${[...new Set(otherErrors)].slice(0, 2).join(' | ')}` : '').slice(0, 200),
	}));

	await close();
	return results;
}

// ------------------------------------------------------------------ android

function findAdb() {
	const exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
	const homes = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Android/Sdk'), process.env.HOME && join(process.env.HOME, 'Library/Android/sdk'), process.env.HOME && join(process.env.HOME, 'Android/Sdk')];
	for (const h of homes) if (h && existsSync(join(h, 'platform-tools', exe))) return join(h, 'platform-tools', exe);
	return 'adb';
}

/**
 * Real Chrome on an emulator or USB phone. `adb reverse` maps the phone's localhost
 * to the proxy, which is also what makes it a secure context (required by VS Code).
 */
async function checkAndroid(serial, ctx) {
	const devices = await android.devices();
	const dev = typeof serial === 'string' ? devices.find((d) => d.serial() === serial) : devices[0];
	if (!dev) throw new Error(`no Android device${typeof serial === 'string' ? ` "${serial}"` : ''} (adb devices is empty; start an emulator or plug in a phone with USB debugging)`);
	const port = new URL(ctx.url).port;
	const adb = findAdb();
	const r = spawnSync(adb, ['-s', dev.serial(), 'reverse', `tcp:${port}`, `tcp:${port}`], { encoding: 'utf8' });
	if (r.status !== 0) throw new Error(`adb reverse failed: ${r.stderr || r.error}`);
	const chromeVersion = /versionName=(\S+)/.exec(await dev.shell('dumpsys package com.android.chrome').then(String))?.[1];
	console.log(`android: ${dev.model()} (${dev.serial()}), Chrome ${chromeVersion ?? '?'}\n`);
	// Map CSS px to screen px once: tap an invisible full-screen overlay and read where it landed.
	let cal = null;
	const ensureCal = async (page) => {
		if (!cal) {
			await dismissChromePrompts();
			await page.evaluate(() => {
				const o = document.createElement('div');
				o.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:transparent';
				o.addEventListener('pointerdown', (e) => { window.__hdCal = { x: e.clientX - (visualViewport?.offsetLeft ?? 0), y: e.clientY - (visualViewport?.offsetTop ?? 0) }; o.remove(); }, { once: true });
				document.body.append(o);
			});
			const [w, h] = /(\d+)x(\d+)/.exec(String(await dev.shell('wm size'))).slice(1).map(Number);
			const sx = Math.round(w / 2), sy = Math.round(h / 2);
			await dev.shell(`input tap ${sx} ${sy}`);
			await page.waitForFunction(() => window.__hdCal, null, { timeout: 10_000 }).catch(async (err) => {
				writeFileSync(join(OUT, 'android-calibration-failed.png'), await dev.screenshot());
				throw new Error(`calibration tap did not reach the page (screen: check-output/android-calibration-failed.png): ${err.message}`);
			});
			const { x: cx, y: cy, dpr } = await page.evaluate(() => ({ ...window.__hdCal, dpr: devicePixelRatio }));
			cal = { dpr, ox: sx - cx * dpr, oy: sy - cy * dpr };
		}
	};
	// Screen position follows the visual viewport, which Chrome pans when the soft keyboard opens.
	const toScreen = async (page, x, y) => {
		await ensureCal(page);
		const vv = await page.evaluate(() => ({ l: visualViewport?.offsetLeft ?? 0, t: visualViewport?.offsetTop ?? 0 }));
		return [Math.round(cal.ox + (x - vv.l) * cal.dpr), Math.round(cal.oy + (y - vv.t) * cal.dpr)];
	};
	const tapAt = async (page, x, y) => {
		const [sx, sy] = await toScreen(page, x, y);
		await dev.shell(`input tap ${sx} ${sy}`);
	};
	const swipe = async (page, x0, y0, x1, y1) => {
		const [a, b] = await toScreen(page, x0, y0);
		const [c, d] = await toScreen(page, x1, y1);
		await dev.shell(`input swipe ${Math.max(1, a)} ${b} ${c} ${d} 250`);
	};
	// Chrome's own first-run / permission sheets sit above the page and swallow taps.
	const dismissChromePrompts = async () => {
		for (const text of ['No thanks', 'Not now', 'No, thanks', 'Dismiss']) {
			await dev.tap({ text }, { timeout: 1500 }).catch(() => {});
		}
	};
	// The "Chrome notifications make things easier" sheet only appears while the
	// permission is undecided; granting it up front keeps it from covering the page.
	await dev.shell('pm grant com.android.chrome android.permission.POST_NOTIFICATIONS').catch(() => {});
	const open = async () => {
		await dev.shell('am force-stop com.android.chrome');
		const context = await dev.launchBrowser();
		const page = context.pages()[0] ?? (await context.newPage());
		await page.waitForTimeout(1500);
		await dismissChromePrompts();
		return { page, close: () => context.close() };
	};
	try {
		return await checkDevice({ name: `Android ${dev.model()}`, open, tapAt, swipe }, ctx);
	} finally {
		spawnSync(adb, ['-s', dev.serial(), 'reverse', '--remove', `tcp:${port}`]);
		await dev.close();
	}
}

// ------------------------------------------------------------------ main

const opts = parseArgs(process.argv.slice(2));
/** The web build the page was served from (proxy/server.mjs: /__handide/editor), or null. */
async function servedBuildOf(proxy) {
	if (!proxy?.token) return null;
	const r = await fetch(`http://localhost:${proxy.port}/__handide/editor`, { headers: { cookie: `vscode-tkn=${proxy.token}`, 'x-handide': '1' } }).catch(() => null);
	const info = await r?.json().catch(() => null);
	return info?.served?.commit ? info.served : null;
}

/**
 * --record: after a full pass, layer/selectors.json testedWith names the build just
 * checked, which handide then serves by default (proxy/server.mjs: pinnedCommit).
 */
function recordTested({ report, served, opts }) {
	if (report.failed || !report.passed) return console.log('not recorded: the check did not pass'), false;
	if (!served?.version) return console.log('not recorded: the web build checked is not known'), false;
	if (opts.mode !== 'extension' || opts.android) return console.log('not recorded: record from the default run (extension mode, emulated devices)'), false;
	const file = join(ROOT, 'layer/selectors.json');
	const text = readFileSync(file, 'utf8');
	const testedWith = { editor: 'VS Code', version: served.version, commit: served.commit, checked: report.date.slice(0, 10), devices: opts.devices, browser: `${opts.browser} ${report.browserVersion ?? ''}`.trim() };
	const next = text.replace(/"testedWith":\s*\{[^}]*\}/, () => `"testedWith": ${JSON.stringify(testedWith)}`);
	if (next === text && !text.includes(JSON.stringify(testedWith))) return console.log('not recorded: testedWith not found in layer/selectors.json'), false;
	writeFileSync(file, next);
	console.log(`recorded: layer/selectors.json testedWith = VS Code ${served.version} (${served.commit.slice(0, 10)})`);
	return true;
}

// Never reuse a profile or marker files after failed cleanup (Windows may keep
// them locked). Every run gets fresh state without deleting another run's files.
mkdirSync(OUT, { recursive: true });
const runDir = mkdtempSync(join(OUT, 'run-'));

let proxy;
let browser;
let exitCode = 1;
try {
	proxy = opts.url ? { url: opts.url, workspace: null, editor: 'external', runDir } : await startProxy({ ...opts, runDir });
	console.log(`artifacts: ${runDir}`);
	if (!proxy.workspace) console.log('note: --url given, edit-korean checks a workspace this script does not control');
	const layerConfig = JSON.parse(readFileSync(join(ROOT, 'layer.config.json'), 'utf8'));
	const selectors = JSON.parse(readFileSync(join(ROOT, 'layer/selectors.json'), 'utf8'));
	console.log(`editor: ${proxy.editor}\nlayer tested with: ${selectors.testedWith.editor} ${selectors.testedWith.version}\nmode: ${opts.mode}\n`);

	const all = [];
	const ctx = { ...proxy, mode: opts.mode, menu: layerConfig.menu };
	if (opts.android) {
		all.push(...(await checkAndroid(opts.android, ctx)));
	} else {
		browser = await BROWSERS[opts.browser].launch();
		console.log(`browser: ${opts.browser} ${browser.version()} (device emulation, not a physical phone)\n`);
		for (const name of opts.devices) {
			const device = DEVICES[name];
			if (!device) throw new Error(`unknown Playwright device "${name}"`);
			const { defaultBrowserType, ...deviceOpts } = device;
			let context;
			const open = async () => {
				// Assertions use VS Code's English labels; WebKit otherwise inherits the
				// host locale, unlike Chromium's default, and can load a language pack.
				context = await browser.newContext({ ...deviceOpts, locale: 'en-US' });
				return { page: await context.newPage(), close: () => context.close() };
			};
			// A real touch swipe (start, moves, end) through the DevTools protocol.
			const swipe = async (page, x0, y0, x1, y1) => {
				const cdp = await context.newCDPSession(page);
				await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
				for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 8, y: y0 + ((y1 - y0) * i) / 8 }] });
				await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
				await cdp.detach();
			};
			all.push(...(await checkDevice({ name, open, swipe: opts.browser === 'chromium' ? swipe : null }, ctx)));
		}
	}

	const failed = all.filter((r) => !r.ok);
	const skipped = all.filter((r) => r.skipped);
	const served = await servedBuildOf(proxy);
	if (served) console.log(`
web build checked: VS Code ${served.version ?? '?'} (${served.commit})`);
	const report = { date: new Date().toISOString(), editor: proxy.editor, served, mode: opts.mode, browser: opts.android ? 'Android Chrome' : `${opts.browser} device emulation (not a physical phone)`, browserVersion: browser?.version(), runDir, testedWith: selectors.testedWith, passed: all.length - failed.length - skipped.length, failed: failed.length, skipped: skipped.length, results: all };
	writeFileSync(join(runDir, 'report.json'), JSON.stringify(report, null, 2));
	writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
	console.log(`\n${report.passed} passed, ${report.failed} failed, ${report.skipped} skipped → check-output/report.json`);
	exitCode = failed.length ? 1 : 0;
	if (opts.record) exitCode = recordTested({ report, served, opts }) ? exitCode : 1;
} catch (err) {
	console.error(`check aborted: ${err.message}`);
} finally {
	if (browser) await browser.close().catch(() => {});
	killTree(proxy?.child);
}
process.exit(exitCode);
