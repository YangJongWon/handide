import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const mobile = readFileSync(new URL('../layer/mobile.js', import.meta.url), 'utf8');
let now = 0, attempts = 0, delays = [], events = [], releaseState;
const ui = vm.createContext({
	BASE: '/__handide/', state: { folder: { path: '/project' }, viewRestored: false },
	Date: { now: () => now },
	api: async () => ({ connected: ++attempts === 2 }),
	setTimeout: (callback, ms) => { delays.push(ms); now += ms; callback(); },
	loadAgents: () => events.push('agents'),
	restoreView: () => { events.push('view'); ui.state.viewRestored = true; },
	startStatePolling: () => events.push('poll'),
	installLinkDropPreview: () => events.push('links'),
	refreshState: () => new Promise((resolve) => { releaseState = resolve; }),
});
vm.runInContext(mobile.slice(mobile.indexOf('async function waitForBridge()'), mobile.indexOf('let stateRefresh = null;')), ui);
assert.equal(await ui.waitForBridge(), true);
assert.deepEqual(delays, [250], 'a newly connected extension is discovered after 250ms rather than 1500ms');
now = 0; delays = []; ui.api = async () => { throw Error('not connected'); };
assert.equal(await ui.waitForBridge(), false);
assert.equal(now, 60_000, 'failed connections keep the bounded startup window');
assert.ok(delays.every((ms) => ms <= 1500));
await ui.startCompanionUi();
assert.deepEqual(events, ['agents', 'view', 'poll', 'links'], 'saved view restores without waiting for a filesystem/status reply');
events = []; ui.state.folder = null; ui.state.viewRestored = false;
const unknownFolder = ui.startCompanionUi();
assert.deepEqual(events, ['agents', 'poll', 'links'], 'unknown workspace waits for its canonical folder before restoring');
ui.state.folder = { path: '/resolved-project' }; releaseState(); await unknownFolder;
assert.equal(events.at(-1), 'view');
console.log('PASS: fast bridge discovery, bounded backoff, immediate known-workspace view and unknown-workspace fallback');

const extension = readFileSync(new URL('../extension/extension.js', import.meta.url), 'utf8');
let finishLayout, registryScans = 0, activations = 0, changed;
const scheduled = [], cleared = [];
const agent = { id: 'test.agent', packageJSON: { contributes: { viewsContainers: { secondarySidebar: [{ id: 'agent', title: 'Agent' }] } } }, activate: async () => { activations++; } };
const host = vm.createContext({
	console, memento: null, selfId: null, selfPath: null, recoveryLog: null, peersTree: null,
	LAST_AGENT_KEY: 'last-agent', linkLayout: null, lastActiveTab: null, revealTimer: null,
	localizedPackages: new Map([['old', {}]]), localize: (_ext, text) => text,
	BUILTIN_HOMES: {},
	PeerFileSystem: class {}, PeersTree: class { load() {} },
	setTimeout: (callback, ms) => { const timer = { callback, ms }; scheduled.push(timer); return timer; },
	setInterval: () => ({}), clearTimeout: (timer) => cleared.push(timer), clearInterval() {},
	startBridge() {}, takeHandoff() {}, restoreReloadViews: async () => {},
	moveViewsToPanel: () => new Promise((resolve) => { finishLayout = resolve; }),
	vscode: {
		extensions: { get all() { registryScans++; return [agent]; }, getExtension: () => agent, onDidChange: (callback) => { changed = callback; return {}; } },
		commands: { registerCommand: () => ({}) }, workspace: { registerFileSystemProvider: () => ({}) },
		window: { createOutputChannel: () => ({}), registerTreeDataProvider: () => ({}), onDidChangeWindowState: () => ({}), tabGroups: { onDidChangeTabs: () => ({}), onDidChangeTabGroups: () => ({}) } },
	},
});
for (const name of ['showView', 'state', 'dropLink', 'revealLinkedEditor', 'insertText', 'create', 'upload', 'uploads', 'readUpload', 'deleteUpload', 'installedExtensions', 'manageExtension', 'searchExtensions', 'installExtension', 'reloadExtension', 'restartExtensionHost', 'searchPeers']) host[name] = () => {};
vm.runInContext(extension.slice(extension.indexOf('let extensionViewCache;'), extension.indexOf('/**\n * Installed extensions')), host);
vm.runInContext(extension.slice(extension.indexOf('async function warmLastAgent()'), extension.indexOf('/** Literal text insertion')), host);
vm.runInContext(extension.slice(extension.indexOf('async function activate(context)'), extension.indexOf('function deactivate()')), host);
assert.equal(host.extensionViews().length, 2);
host.extensionViews(); assert.equal(registryScans, 1, 'repeat picker reads do not rescan extensions');
const context = { subscriptions: [], extension: { id: 'handide.mobile' }, extensionPath: '/extension', globalState: { get: () => 'test.agent' } };
let complete = false;
const activation = host.activate(context).then(() => { complete = true; });
assert.equal(scheduled.length, 1); assert.equal(scheduled[0].ms, 0);
await scheduled[0].callback();
assert.equal(activations, 1, 'last agent warms while layout is still pending');
assert.equal(complete, false);
changed(); assert.equal(host.localizedPackages.size, 0);
host.extensionViews(); assert.equal(registryScans, 2, 'extension installs/removals invalidate the picker cache');
finishLayout(); await activation;
for (const subscription of context.subscriptions) subscription.dispose?.();
assert.ok(cleared.includes(scheduled[0]), 'disposal cancels a pending warm-up');
console.log('PASS: agent warm-up has no 1200ms delay, overlaps layout, cancels on dispose and invalidates extension caches');
