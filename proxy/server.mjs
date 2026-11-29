#!/usr/bin/env node
// handide proxy: sits in front of the editor's own `serve-web` and injects the mobile layer.
//
//   phone ──http/ws──> proxy (:9000) ──> serve-web (127.0.0.1 only)
//
// serve-web only accepts `Host: localhost:*` and bakes the host it sees into the page
// (remoteAuthority, CSP). So upstream requests are sent as localhost, and the
// responses are rewritten back to whatever host the phone used.
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import { randomBytes, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFile, readdir, writeFile, stat, mkdir, copyFile, access, cp, rm } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSessionKeeper, phoneCookie, phoneOf } from './sessions.mjs';
import { detectEditorCli, editorVersion, servedBuild, serverBuild, serveWebCacheDir, startReaper, startServeWeb, stopOrphanedServers, watchServeWeb } from './editor.mjs';
import { ensureCert, lanAddresses } from './tls.mjs';
import { accessInfo, connectJson, isConnectAllowed, renderConnectPage } from './connect.mjs';
import { PHONE_APP_URL, openBrowser, setupRemote, startTailscale } from './tailscale.mjs';
import { readRemoteSettings, runRemoteSetup } from './remote-setup.mjs';
import { startCloudflare } from './cloudflare.mjs';
import { canServeWebviews, isWebviewAsset, isWebviewHost, patchWebviewHost, useLocalWebviews, withToken } from './webview.mjs';
import { createBridge } from './bridge.mjs';
import { serviceCommand } from './service.mjs';
import { createPortForwarder } from './ports.mjs';
import { createScreenLink } from './screen-link.mjs';
import { createDroidLink } from './droid-link.mjs';
import { startHeartbeat } from './heartbeat.mjs';
import { CDN_PREFIX, createCdnProxy, useCdnProxy } from './cdn.mjs';
import { createFileLinks } from './filelink.mjs';
import { createNlsProvider } from './nls.mjs';
import { createPush } from './push.mjs';
import { createNotificationMail } from './notification-mail.mjs';
import { createAgentOrder } from './agent-order.mjs';
import { createAssetServer } from './assets.mjs';
import { importDesktopExtensions, removeImportedExtensions } from './extensions.mjs';
import { createDeviceRouter, devicesCommand } from './devices.mjs';
import { createPeerRelay, createProjectShare, rememberFolder, writeWorkspace } from './projects.mjs';
import { peerCommand, peerLauncherEnv } from './peer.mjs';
import { desktopCommand, sshCommand } from './desktop.mjs';
import { switchAgent, switchCommand } from './switch.mjs';
import { CAMERA_STATUS_PATH, CAMERA_WS_PATH, cameraCommand, createCamera } from './camera.mjs';
import QRCode from 'qrcode';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LAYER_DIR = join(ROOT, 'layer');
const PROFILE_DIR = join(ROOT, 'profile');
const LAYER_PREFIX = '/__handide/';
// Personal layer config; --config points elsewhere (the automated check uses this).
let CONFIG_PATH = join(ROOT, 'layer.config.json');
// PC-side page with a large QR code; filled in once the server is listening.
const CONNECT_PATH = '/__handide/connect';
// The same as JSON, for the desktop extension's QR panel; ?folder= picks the project.
const CONNECT_JSON_PATH = '/__handide/connect.json';
let CONNECT = null;

// Which VS Code web UI the phone gets, against the build the layer was checked on
// (layer/selectors.json testedWith). The layer reads it from /__handide/editor.
const EDITOR = { cli: null, desktop: null, tested: null, pinned: null, served: null };

/**
 * The server build serve-web is told to use: the checked one (testedWith.commit) unless
 * the layout config says "editorServer": "latest" or --server-commit names another.
 */
async function pinnedCommit(opts) {
	if (opts.serverCommit) return opts.serverCommit === 'latest' ? null : opts.serverCommit;
	const config = await readFile(CONFIG_PATH, 'utf8').then(parseJsonc, () => ({}));
	if (config.editorServer === 'latest') return null;
	return /^[0-9a-f]{40}$/.test(EDITOR.tested?.commit ?? '') ? EDITOR.tested.commit : null;
}

/** Notes the build a workbench page came from; says so once when it is not the checked one. */
function noteServedBuild(html, log) {
	const build = EDITOR.cli && servedBuild(EDITOR.cli, html);
	if (!build || build.commit === EDITOR.served?.commit) return;
	EDITOR.served = build;
	const name = build.version ? `VS Code ${build.version}` : `VS Code build ${build.commit.slice(0, 10)}`;
	if (build.commit === EDITOR.tested?.commit) return log(`phone web UI: ${name}, the build handide was checked on`);
	log(`phone web UI: ${name}, not the build handide was checked on (${EDITOR.tested?.version ?? 'none recorded'}).`);
	log('  If the phone layout misbehaves, the layer steps aside and shows plain VS Code; "npm run check" in the handide folder tells what changed.');
}

// The open files the desktop editor hands to the phone with its phone button
// (desktop/extension.js), kept per folder until the phone's editor on that folder takes
// them (extension/extension.js: takeHandoff, through the bridge's /handoff).
const HANDOFF_PATH = '/__handide/handoff';
const HANDOFF_TTL_MS = 30 * 60_000;
const HANDOFFS = new Map(); // folder key -> { files, active, selection, at }
const folderKey = (p) => {
	const r = resolve(String(p)).replace(/[\\/]+$/, '');
	return process.platform === 'win32' ? r.toLowerCase() : r;
};

const readBody = (req, limit) =>
	new Promise((ok, fail) => {
		const chunks = [];
		let size = 0;
		req.on('data', (c) => {
			size += c.length;
			if (size > limit) {
				fail(new Error('body too large'));
				req.destroy();
			} else chunks.push(c);
		});
		req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
		req.on('error', fail);
	});

async function receiveHandoff(req, res) {
	// The custom header keeps a web page in this PC's browser from posting one: it would need CORS.
	if (req.headers['x-handide'] !== '1') return res.writeHead(403).end();
	let body;
	try {
		body = JSON.parse(await readBody(req, 256 << 10));
	} catch {
		return res.writeHead(400).end();
	}
	if (typeof body?.folder !== 'string' || !body.folder || !Array.isArray(body.files)) return res.writeHead(400).end();
	const files = body.files.filter((f) => typeof f === 'string' && !f.split('/').includes('..')).slice(0, 50);
	const active = typeof body.active === 'string' && files.includes(body.active) ? body.active : null;
	const selection = Array.isArray(body.selection) && body.selection.length === 4 && body.selection.every((n) => Number.isInteger(n) && n >= 0) ? body.selection : null;
	HANDOFFS.set(folderKey(body.folder), { files, active, selection, at: Date.now() });
	res.writeHead(204, { 'cache-control': 'no-store' }).end();
}

/** GET /handoff?folder= on the bridge: the files handed over for that folder, once. */
function takeHandoff(req, res) {
	const folder = new URL(req.url, 'http://bridge').searchParams.get('folder');
	const key = folder && folderKey(folder);
	const handoff = key && HANDOFFS.get(key);
	if (handoff) HANDOFFS.delete(key);
	const fresh = handoff && Date.now() - handoff.at < HANDOFF_TTL_MS ? handoff : null;
	res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
	res.end(JSON.stringify(fresh));
}

async function serveConnect(req, res) {
	const headers = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' };
	if (!isConnectAllowed(req)) {
		res.writeHead(403, { ...headers, 'content-type': 'text/plain; charset=utf-8' });
		res.end('This page is only available on the PC running handide: http://localhost:<port>/__handide/connect');
		return;
	}
	if (req.method === 'POST') return receiveHandoff(req, res);
	if (!CONNECT) {
		res.writeHead(503, { ...headers, 'content-type': 'text/plain; charset=utf-8', 'retry-after': '2' });
		res.end('handide is still starting, reload in a moment.');
		return;
	}
	const [pathname, query = ''] = req.url.split('?');
	if (pathname === CONNECT_JSON_PATH) {
		const folder = new URLSearchParams(query).get('folder') || undefined;
		res.writeHead(200, { ...headers, 'content-type': 'application/json; charset=utf-8' });
		res.end(JSON.stringify(await connectJson(CONNECT.info, { selfSigned: CONNECT.selfSigned, folder, remote: CONNECT.remote, server: fileURLToPath(import.meta.url) })));
		return;
	}
	res.writeHead(200, { ...headers, 'content-type': 'text/html; charset=utf-8' });
	res.end(await renderConnectPage(CONNECT.info, CONNECT));
}

const isConnectRequest = (req) => {
	const pathname = req.url.split('?')[0];
	return req.method === 'GET' ? [CONNECT_PATH, CONNECT_JSON_PATH].includes(pathname) : req.method === 'POST' && pathname === HANDOFF_PATH;
};

const MIME = {
	'.css': 'text/css; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
};

// Per-user home, like other editors keep theirs (~/.vscode, ~/.cursor): mobile profile,
// extension, certificate, token and personal layout. HANDIDE_HOME overrides it.
const HOME_DIR = process.env.HANDIDE_HOME || join(os.homedir(), '.handide');
const LEGACY_DATA_DIR = join(ROOT, '.handide-data'); // before handide became a global command

/** The handide home without --data-dir: $HANDIDE_HOME as given, else the old in-repo data while ~/.handide does not exist yet. */
const defaultDataDir = () => (process.env.HANDIDE_HOME || existsSync(HOME_DIR) || !existsSync(LEGACY_DATA_DIR) ? HOME_DIR : LEGACY_DATA_DIR);

const USAGE = `handide — your VS Code on your phone

Usage:  handide [folder] [options]      (folder defaults to the current directory)
        handide remote [--public]       one-time setup to use it away from home (Tailscale):
                                        own devices only, or --public for a link that
                                        works from the whole internet
        handide remote setup           set up the normal Tailscale connection (no API key)
        handide remote status [--json]  inspect this app's connection
        handide devices add <name> <link>
                                        add another PC running handide (its printed link);
                                        the phone then switches PCs in the menu
        handide devices [remove <name>] list (with online state) or remove those PCs
        handide peer [<pc> ls|cat|stat|grep ...]  read another PC's project, from a
                                        terminal in the editor (see "handide peer help")
        handide ssh                     once per PC: SSH server on, so the other PCs'
                                        desktop editors can open projects here
        handide desktop                 VS Code / Cursor here: "Open Project on Another PC"
                                        (opens it on that PC through Remote - SSH)
        handide service install [folder] [options]
                                        run handide at logon and start it again whenever it
                                        exits (Windows Startup, macOS launchd, Linux systemd);
                                        once on every PC, so one PC down never stops the rest
        handide service [status|uninstall]

  (default)           print the Tailscale QR/link; use LAN as a fallback when not set up
  --local             this PC only (http://localhost), no LAN, no certificate
  --port <n>          port (default 9000)
  --service-name <name> use an already configured Tailscale Service (optional)
  --host <addr>       listen address (default 0.0.0.0, or 127.0.0.1 with --local)
  --new-token         issue a new access token (old phone links stop working)
  --token <secret>    use this access token (default: kept in the handide home, or $HANDIDE_TOKEN)
  --editor <path>     editor CLI with serve-web (default: auto-detect VS Code)
  --private           away-from-home link only for devices signed in to your tailnet
                      (Tailscale app on the phone, same account). The default.
  --public            away-from-home link that works from the whole internet (Tailscale
                      Funnel), nothing to install on the phone; the access token in the
                      link is its only lock. "handide remote --public" makes it the default.
  --cloudflare        away-from-home link without any account (Cloudflare Quick Tunnel;
                      a new random address on every run)
  --no-remote         no away-from-home link, LAN only
  --cert <file> --key <file>  serve HTTPS with your own certificate (e.g. from "tailscale cert")
  --data-dir <path>   handide home (default ~/.handide, or $HANDIDE_HOME)
  --config <path>     layout config (default <handide home>/layer.config.json)
  --open              open the connect page (large QR code) in this PC's browser
  --reset-profile     overwrite the mobile VS Code settings with handide's defaults
  --upstream <port>   use an already running serve-web on localhost:<port>
  --server-commit <sha|latest>
                      VS Code web build to serve (default: the one handide was checked
                      on, layer/selectors.json; "editorServer": "latest" in the layout
                      config makes "latest" the default)

Phones need a secure context (https, or localhost): VS Code refuses to connect
over plain http://<LAN-IP>. The default LAN mode takes care of that. Other ways:
  Android over USB:  handide --local, then adb reverse tcp:9000 tcp:9000 and open http://localhost:9000
  Anywhere:          run "handide remote" once (Tailscale on this PC and the phone); handide
                     then publishes a fixed https://<machine>.<tailnet>.ts.net by itself.
                     Nothing on the phone: "handide remote --public". No account: --cloudflare.
`;

function parseArgs(argv) {
	const opts = {
		port: undefined, // saved by remote setup, otherwise 9000
		host: undefined, // default: LAN with automatic HTTPS; --local: this PC only
		local: false,
		folder: process.cwd(),
		dataDir: undefined,
		token: undefined,
		newToken: false,
		editor: undefined,
		upstream: undefined,
		resetProfile: false,
		config: undefined,
		cert: undefined,
		key: undefined,
		remote: undefined, // 'private' | 'public' | 'cloudflare' | 'off'; unset: the saved choice (resolveHome)
		open: false,
	};
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		const next = () => argv[++i];
		if (a === '--port') opts.port = Number(next());
		else if (a === '--host') opts.host = next();
		else if (a === '--service-name') {
			opts.tailscaleService = next();
			if (!opts.tailscaleService || opts.tailscaleService.startsWith('-')) throw Error('Missing --service-name value.');
		}
		else if (a === '--local') opts.local = true;
		else if (a === '--folder') opts.folder = resolve(next());
		else if (a === '--data-dir') opts.dataDir = resolve(next());
		else if (a === '--token') opts.token = next();
		else if (a === '--new-token') opts.newToken = true;
		else if (a === '--editor') opts.editor = next();
		else if (a === '--upstream') opts.upstream = Number(next());
		else if (a === '--server-commit') opts.serverCommit = next();
		else if (a === '--reset-profile') opts.resetProfile = true;
		else if (a === '--open') opts.open = true;
		else if (a === '--config') opts.config = resolve(next());
		else if (a === '--cert') opts.cert = resolve(next());
		else if (a === '--key') opts.key = resolve(next());
		else if (a === '--private') opts.remote = 'private';
		else if (a === '--public') opts.remote = 'public';
		else if (a === '--cloudflare') opts.remote = 'cloudflare';
		else if (a === '--no-remote' || a === '--no-tailscale') opts.remote = 'off';
		else if (a === '-h' || a === '--help') {
			console.log(USAGE);
			process.exit(0);
		} else if (!a.startsWith('-')) opts.folder = resolve(a);
		else {
			console.error(`unknown option ${a}

${USAGE}`);
			process.exit(2);
		}
	}
	return opts;
}

const VALUE_OPTIONS = new Set(['--port', '--host', '--service-name', '--folder', '--data-dir', '--token', '--editor', '--upstream', '--server-commit', '--config', '--cert', '--key']);
const PATH_OPTIONS = new Set(['--folder', '--data-dir', '--config', '--cert', '--key']);

/**
 * How "handide service install [folder] [options]" starts handide on each run: the folder
 * and paths made absolute, and without the options that would act again on every restart.
 */
function serviceRun(args, log) {
	const opts = parseArgs(args); // checks the options as a normal start would
	const kept = [];
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '--new-token' || a === '--open') {
			log(`${a} is left out: it would act again on every restart`);
			continue;
		}
		if (VALUE_OPTIONS.has(a)) {
			const v = args[++i];
			if (a !== '--folder') kept.push(a, PATH_OPTIONS.has(a) ? resolve(v) : v);
		} else if (a.startsWith('-')) kept.push(a);
		// a bare word is the folder, passed below
	}
	const dataDir = opts.dataDir ?? defaultDataDir();
	return { run: [process.execPath, fileURLToPath(import.meta.url), opts.folder, ...kept], folder: opts.folder, dataDir };
}

// Who the link from anywhere is for, chosen by "handide remote [--public]": 'private'
// (own tailnet devices) or 'public' (Tailscale Funnel). Start options override it.
const REMOTE_CHOICES = new Set(['private', 'public']);
const remoteChoiceFile = (dataDir) => join(dataDir, 'remote');

async function readRemoteChoice(dataDir) {
	const v = (await readFile(remoteChoiceFile(dataDir), 'utf8').catch(() => '')).trim();
	return REMOTE_CHOICES.has(v) ? v : null;
}

async function saveRemoteChoice(dataDir, choice) {
	await mkdir(dataDir, { recursive: true });
	await writeFile(remoteChoiceFile(dataDir), `${choice}\n`);
}

/** Fills in the per-user defaults: handide home, persistent token, personal layout config, remote choice. */
export async function resolveHome(opts, log = () => {}) {
	if (!opts.dataDir) opts.dataDir = defaultDataDir();
	await mkdir(opts.dataDir, { recursive: true });
	const remoteSettings = await readRemoteSettings(opts.dataDir, 'handide');
	opts.port ??= remoteSettings?.port ?? 9000;
	opts.tailscaleService ||= process.env.HANDIDE_TAILSCALE_SERVICE || remoteSettings?.name || 'handide';

	// The token is kept so links saved on the phone keep working across restarts.
	const tokenFile = join(opts.dataDir, 'token');
	const installedBefore = existsSync(tokenFile);
	if (!opts.token) opts.token = process.env.HANDIDE_TOKEN;
	if (!opts.token && !opts.newToken) opts.token = (await readFile(tokenFile, 'utf8').catch(() => '')).trim() || undefined;
	if (!opts.token) {
		opts.token = randomBytes(18).toString('base64url');
		await writeFile(tokenFile, `${opts.token}\n`, { mode: 0o600 });
	}

	if (!opts.remote) {
		const saved = await readRemoteChoice(opts.dataDir);
		if (saved) opts.remote = saved;
		else if (installedBefore) {
			// Before 0.5 the link from anywhere was public by default; phones of existing
			// installs have no Tailscale app, so they keep that until "handide remote" changes it.
			opts.remote = 'public';
			await saveRemoteChoice(opts.dataDir, 'public');
			log('The link from anywhere stays public for this existing install (anyone with the link can use this PC).');
			log('Own devices only from now on: "handide remote" (then the Tailscale app on the phone).');
		} else {
			opts.remote = 'private';
			await saveRemoteChoice(opts.dataDir, 'private'); // so the next run is not taken for an existing install
		}
	}

	// Personal layout: created from handide's defaults on first run, then it is the user's.
	if (!opts.config) {
		opts.config = join(opts.dataDir, 'layer.config.json');
		if (!existsSync(opts.config)) await copyFile(join(ROOT, 'layer.config.json'), opts.config);
	}
}

/** Parses VS Code's JSON-with-comments files (comments and trailing commas). */
export function parseJsonc(text) {
	let out = '';
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (c === '"') {
			const start = i;
			for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++;
			out += text.slice(start, i + 1);
		} else if (c === '/' && text[i + 1] === '/') {
			while (i < text.length && text[i] !== '\n') i++;
			out += '\n';
		} else if (c === '/' && text[i + 1] === '*') {
			i = text.indexOf('*/', i + 2);
			if (i < 0) break;
			i++;
		} else out += c;
	}
	return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

/** Keybindings the layer dispatches, generated from layer/commands.json. */
export async function layerKeybindings() {
	const { modifiers, tabs, actions } = JSON.parse(await readFile(join(LAYER_DIR, 'commands.json'), 'utf8'));
	const chord = (key) => `${modifiers}+${key.toLowerCase()}`;
	const tabBindings = Object.entries(tabs).map(([tab, key]) => ({ key: chord(key), command: 'handide.tab', args: { tab } }));
	const actionBindings = Object.values(actions)
		.filter(({ key }) => key)
		.map(({ key, command }) => ({ key: chord(key), command }));
	return [...tabBindings, ...actionBindings];
}

/**
 * Seeds the private data dir with the mobile profile.
 *
 * In serve-web, *user* settings and keybindings live in the browser (IndexedDB), so
 * the server-side User/ folder is ignored. What the server does read:
 *  - data/Machine/settings.json ("Remote" settings) → the mobile settings.
 *    Copied once, then it is the user's, unless --reset-profile.
 *  - installed extensions → the companion extension contributes the layer keybindings
 *    plus the user's extras from profile/keybindings.json; the desktop editors'
 *    extensions are linked in (proxy/extensions.mjs) unless importExtensions is false.
 */
async function seedProfile(dataDir, reset, log) {
	const machineDir = join(dataDir, 'data', 'Machine');
	await mkdir(machineDir, { recursive: true });
	const settings = join(machineDir, 'settings.json');
	const hasSettings = await access(settings).then(() => true, () => false);
	if (!hasSettings || reset) await copyFile(join(PROFILE_DIR, 'settings.json'), settings);
	else await addNewProfileSettings(settings);

	const config = parseJsonc(await readFile(CONFIG_PATH, 'utf8'));
	if (config.companion?.mode === 'builtin') await uninstallCompanion(dataDir);
	else await installCompanion(dataDir);

	const extDir = join(dataDir, 'extensions');
	if (config.importExtensions === false) return removeImportedExtensions(extDir);
	try {
		const imported = await importDesktopExtensions(extDir, { skipIds: [await companionId()] });
		for (const [source, ids] of Object.entries(imported)) log(`extensions from ${source}: ${ids.join(', ')}`);
	} catch (err) {
		log(`could not bring in desktop extensions: ${err.message}`);
	}
}

async function companionId() {
	const { publisher, name } = JSON.parse(await readFile(join(ROOT, 'extension', 'package.json'), 'utf8'));
	return `${publisher}.${name}`;
}

/** builtin mode: the layer uses VS Code's default shortcuts, so the companion is removed. */
async function uninstallCompanion(dataDir) {
	const registryPath = join(dataDir, 'extensions', 'extensions.json');
	const registry = await readFile(registryPath, 'utf8').then(JSON.parse, () => null);
	if (!registry) return;
	const id = (await companionId()).toLowerCase();
	const keep = registry.filter((e) => e.identifier?.id?.toLowerCase() !== id);
	if (keep.length !== registry.length) await writeFile(registryPath, JSON.stringify(keep));
}

/** Adds settings introduced in newer handide profiles; values the user already has are kept. */
async function addNewProfileSettings(settingsPath) {
	const profile = parseJsonc(await readFile(join(PROFILE_DIR, 'settings.json'), 'utf8'));
	const current = parseJsonc(await readFile(settingsPath, 'utf8'));
	let changed = false;
	// Defaults handide itself changed: replaced only while the user still has the old default.
	const UPGRADES = [['workbench.editor.showTabs', 'single'], ['workbench.editor.showTabs', 'none']];
	for (const [key, oldDefault] of UPGRADES) {
		if (current[key] === oldDefault && profile[key] !== undefined && profile[key] !== oldDefault) {
			current[key] = profile[key];
			changed = true;
		}
	}
	for (const [k, v] of Object.entries(profile)) {
		if (!(k in current)) {
			current[k] = v;
			changed = true;
		} else if (Array.isArray(v) && Array.isArray(current[k])) {
			// List settings (e.g. commandsToSkipShell): add new entries, keep the user's.
			const added = v.filter((x) => !current[k].includes(x));
			if (added.length) {
				current[k] = [...current[k], ...added];
				changed = true;
			}
		}
	}
	if (!changed) return;
	const header = '// handide mobile settings (Remote settings of the handide VS Code). Edit freely.\n';
	await writeFile(settingsPath, header + JSON.stringify(current, null, 2) + '\n');
}

/** Installs extension/ into the private extensions dir, with generated keybindings. */
async function installCompanion(dataDir) {
	const src = join(ROOT, 'extension');
	const manifest = JSON.parse(await readFile(join(src, 'package.json'), 'utf8'));
	const layer = await layerKeybindings();
	const layerKeys = new Set(layer.map((b) => b.key));
	const extras = parseJsonc(await readFile(join(PROFILE_DIR, 'keybindings.json'), 'utf8')).filter((b) => !layerKeys.has(b.key));
	manifest.contributes = { ...manifest.contributes, keybindings: [...extras, ...layer] };

	const extDir = join(dataDir, 'extensions');
	const id = `${manifest.publisher}.${manifest.name}`;
	const folder = `${id}-${manifest.version}`;
	const dest = join(extDir, folder);
	await rm(dest, { recursive: true, force: true });
	// Copies of other versions: the registry below forgets them, so nothing would load them again.
	for (const old of await readdir(extDir).catch(() => [])) {
		if (old !== folder && old.toLowerCase().startsWith(`${id.toLowerCase()}-`)) await rm(join(extDir, old), { recursive: true, force: true }).catch(() => {});
	}
	await cp(src, dest, { recursive: true, filter: (p) => !p.includes(`${sep}node_modules`) });
	await writeFile(join(dest, 'package.json'), JSON.stringify(manifest, null, '\t') + '\n');

	// The server only loads extensions listed in its registry.
	const registryPath = join(extDir, 'extensions.json');
	const registry = await readFile(registryPath, 'utf8').then(JSON.parse, () => []);
	const fileUrl = pathToFileURL(dest);
	const entry = {
		identifier: { id },
		version: manifest.version,
		location: { $mid: 1, fsPath: dest, path: fileUrl.pathname, scheme: 'file' },
		relativeLocation: folder,
		metadata: { installedTimestamp: Date.now(), source: 'vsix', pinned: true },
	};
	const others = registry.filter((e) => e.identifier?.id?.toLowerCase() !== id.toLowerCase());
	await writeFile(registryPath, JSON.stringify([...others, entry]));
}

function freePort() {
	return new Promise((resolvePort, reject) => {
		const srv = net.createServer();
		srv.listen(0, '127.0.0.1', () => {
			const { port } = srv.address();
			srv.close(() => resolvePort(port));
		});
		srv.on('error', reject);
	});
}

async function layerVersion() {
	const hash = createHash('sha1');
	for (const f of ['mobile.css', 'mobile.js', 'file-links.js', 'notification-export.js', 'selectors.json', 'commands.json']) {
		const s = await stat(join(LAYER_DIR, f)).catch(() => null);
		hash.update(`${f}:${s?.mtimeMs ?? 0}`);
	}
	return hash.digest('hex').slice(0, 10);
}

const serveAsset = createAssetServer();
async function serveLayer(req, res) {
	const url = new URL(req.url, 'http://x');
	const rel = decodeURIComponent(url.pathname.slice(LAYER_PREFIX.length));
	// config.json lives at the repo root so users (and the skill) edit one obvious file.
	const file = rel === 'config.json' ? CONFIG_PATH : normalize(join(LAYER_DIR, rel));
	if (rel !== 'config.json' && !file.startsWith(LAYER_DIR + sep)) {
		res.writeHead(403).end();
		return;
	}
	return serveAsset(req, res, file, {
		type: MIME[extname(file)] || 'application/octet-stream',
		privateConfig: rel === 'config.json',
		// The fallback worker covers the editor page at "/" (layer/sw.js).
		headers: rel === 'sw.js' ? { 'service-worker-allowed': '/' } : {},
	});
}

// Restricted Mode turns every extension off, the companion included, which leaves the
// phone without its layout and agents. The trust prompt is per browser, so it would
// come back on every new phone or browser; the access token already guards the server.
async function workspaceTrustWanted() {
	const config = await readFile(CONFIG_PATH, 'utf8').then(parseJsonc, () => ({}));
	return config.workspaceTrust === true;
}

function disableWorkspaceTrust(html) {
	return html.replace(/(&quot;|")enableWorkspaceTrust\1:true/, '$1enableWorkspaceTrust$1:false');
}

// ---------------------------------------------------------------- home screen and push
//
// "Add to Home Screen" makes handide an app of its own; on iPhone only such an app may get
// notifications. A home-screen app keeps its own cookies, so it starts from the link with
// the access token (given only to a browser that already has it).
const tokenCookie = (req) => {
	for (const part of (req.headers.cookie || '').split(';')) {
		const [k, ...v] = part.trim().split('=');
		if (k === 'vscode-tkn') return v.join('=');
	}
	return null;
};

function serveManifest(req, res, token) {
	const authed = tokenCookie(req) === token;
	res.writeHead(200, { 'content-type': 'application/manifest+json', 'cache-control': 'no-store' });
	res.end(
		JSON.stringify({
			name: 'handide',
			short_name: 'handide',
			id: '/',
			start_url: authed ? `/?tkn=${encodeURIComponent(token)}` : '/',
			scope: '/',
			display: 'standalone',
			background_color: '#1e1e1e',
			theme_color: '#1e1e1e',
			// The extension's icon (desktop/icon.svg), full bleed: the phone rounds it itself.
			icons: [
				{ src: `${LAYER_PREFIX}app-icon.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
				{ src: `${LAYER_PREFIX}app-icon.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
			],
		}),
	);
}

/**
 * Bare "/" without ?tkn= / cookie used to hit serve-web's 403. The phone service worker
 * treated that as "This PC is not answering", then never loaded the workbench — so it also
 * never updated itself. A 200 gate clears the worker and points at the QR / token link.
 */
function serveAuthGate(res) {
	res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
	res.end(`<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>handide</title>
<style>
body{font:16px/1.55 system-ui,-apple-system,sans-serif;max-width:28em;margin:40px auto;padding:0 16px;color-scheme:light dark}
h1{font-size:1.25rem;margin:0 0 8px}p{margin:0 0 12px;opacity:.9}code{font-size:.9em}
</style>
<h1>링크에 접속 토큰이 필요합니다</h1>
<p>주소만 열면 (<code>…ts.net/</code>) 편집기가 열리지 않습니다. PC의 QR 페이지에서 <b>?tkn=…</b> 가 붙은 전체 링크를 열거나 QR을 찍으세요.</p>
<p>PC: <code>http://localhost:9000/__handide/connect</code></p>
<p id="s">이전 접속 기록 지우는 중…</p>
<script>
(async () => {
	try {
		const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
		await Promise.all(regs.map((r) => r.unregister()));
		if (window.caches?.keys) for (const k of await caches.keys()) await caches.delete(k);
		document.getElementById('s').textContent = '지웠습니다. 이제 PC QR의 전체 링크를 여세요.';
	} catch {
		document.getElementById('s').textContent = '이제 PC QR의 전체 링크를 여세요.';
	}
})();
</script></html>`);
}

async function serveIcon(res) {
	try {
		const png = await readFile(join(ROOT, 'desktop', 'icon.png'));
		res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' });
		res.end(png);
	} catch {
		res.writeHead(404).end();
	}
}

/**
 * A download that finished on this PC (seen by handremote) goes to the phones that turned
 * notifications on; tapping it opens handide on handremote with that download's choices.
 */
function watchDownloadsForPush({ screen, push, log }) {
	const TEXT = {
		ko: ['다운로드 완료', '눌러서 열기'],
		en: ['Download finished', 'Tap to open it'],
		ja: ['ダウンロード完了', 'タップして開く'],
		zh: ['下载完成', '点按以打开'],
	};
	let seen = null;
	setInterval(async () => {
		if (!push.subscribed) return void (seen = null);
		const s = await screen.state();
		if (!s?.downloads || s.now == null) return;
		if (seen == null) return void (seen = s.now);
		const fresh = s.downloads.filter((d) => d.at > seen);
		if (!fresh.length) return;
		seen = Math.max(...fresh.map((d) => d.at));
		for (const d of fresh) {
			const sent = await push.send((lang) => {
				const [title, hint] = TEXT[lang] || TEXT.en;
				return { title: `⬇ ${title}`, body: `${d.name}\n${hint}`, tag: `download-${d.id}`, url: `/?hd-download=${d.id}` };
			});
			log(`push: "${d.name}" sent to ${sent} phone(s)`);
		}
	}, 4000).unref();
}

function injectLayer(html, version) {
	const css = `<link rel="stylesheet" href="${LAYER_PREFIX}mobile.css?v=${version}">`;
	const js = `<script type="module" src="${LAYER_PREFIX}mobile.js?v=${version}"></script>`;
	const app = [
		`<link rel="manifest" href="${LAYER_PREFIX}manifest.webmanifest">`,
		`<link rel="apple-touch-icon" sizes="180x180" href="${LAYER_PREFIX}apple-touch-icon.png">`,
		'<meta name="apple-mobile-web-app-capable" content="yes">',
		'<meta name="mobile-web-app-capable" content="yes">',
		'<meta name="apple-mobile-web-app-title" content="handide">',
		'<meta name="apple-mobile-web-app-status-bar-style" content="default">',
	].join('\n\t');
	// VS Code's own (named "Code", with its icon): the home-screen app is handide.
	html = html.replace(/<link[^>]+rel="(?:manifest|apple-touch-icon)"[^>]*>\s*/gi, '').replace(/<meta[^>]+name="apple-mobile-web-app-[^"]*"[^>]*>\s*/gi, '');
	const head = `${app}\n\t${css}`;
	const withCss = html.includes('</head>') ? html.replace('</head>', `\t${head}\n\t</head>`) : head + html;
	return withCss.includes('</html>') ? withCss.replace('</html>', `${js}\n</html>`) : withCss + js;
}

function createProxy({ upstreamPort, log, tls, selfSigned, token, bridge, ports, devices, share, sessions, screen, droid, camera, push, nls }) {
	const appInstance = randomBytes(18).toString('base64url');
	const cdn = createCdnProxy({ token, log, nls });
	const fileLinks = createFileLinks({ token, log });
	const upHost = `localhost:${upstreamPort}`;

	const clientBase = (req) => {
		const proto = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http');
		return { host: req.headers.host || upHost, proto };
	};
	const toUpstreamHeaders = (req) => {
		const headers = { ...req.headers, host: upHost };
		if (headers.origin) headers.origin = `http://${upHost}`;
		if (headers.referer) headers.referer = headers.referer.replace(/^https?:\/\/[^/]+/, `http://${upHost}`);
		return headers;
	};

	const handler = async (req, res) => {
		if (isConnectRequest(req)) return serveConnect(req, res);
		// The phone as this PC's webcam (proxy/camera.mjs): always this PC's, like the upgrade below.
		if (camera && req.url.split('?')[0] === CAMERA_STATUS_PATH) return camera.handle(req, res);
		// Links to the phone's uploads for someone else (proxy/filelink.mjs): this PC's files.
		if (fileLinks.handle(req, res)) return;
		// This PC's project, asked for by handide on another PC (proxy/projects.mjs).
		if (share?.handle(req, res)) return;
		// Another PC picked on the phone: everything else is that PC's (proxy/devices.mjs).
		if (devices?.handle(req, res, clientBase(req).proto)) return;
		const pathname = req.url.split('?')[0];
		// A tiny, disk-free reachability probe for mobile network transitions.
		if (pathname === `${LAYER_PREFIX}health`) {
			// The fallback page probes other PCs from this origin and must be able to read the status.
			res.writeHead(204, { 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'x-hand-app': 'handide', 'x-hand-instance': appInstance });
			return res.end();
		}
		// The PC's windows and widgets, from handremote when it runs here (proxy/screen-link.mjs).
		if (screen?.handle(req, res)) return;
		// The cloud Android device, from handdroid when it runs here (proxy/droid-link.mjs).
		if (droid?.handle(req, res)) return;
		// Notifications to the phone (proxy/push.mjs) and what a home-screen handide needs.
		if (push?.handle(req, res)) return;
		if (pathname === `${LAYER_PREFIX}manifest.webmanifest`) return serveManifest(req, res, token);
		if (pathname === `${LAYER_PREFIX}icon.png`) return serveIcon(res);
		// localhost:<port> links opened on the phone (dev servers on the PC).
		if (ports?.handle(req, res)) return;
		// VS Code's marketplace control list and the like, which the CDN serves to localhost pages only.
		if (req.url.startsWith(CDN_PREFIX)) return void cdn.handle(req, res);
		if (bridge && (pathname.startsWith('/__handide/bridge/') || pathname.startsWith('/__handide/notifications/') || ['/__handide/agent-order', '/__handide/fs', '/__handide/fs/find', '/__handide/git', '/__handide/sessions', '/__handide/sessions/release', '/__handide/editor', '/__handide/editor/report'].includes(pathname))) return bridge.handleLayer(req, res, pathname);
		if (req.url.startsWith(LAYER_PREFIX)) return serveLayer(req, res);

		const { host, proto } = clientBase(req);
		const pageUrl = new URL(req.url, `${proto}://${host}`);
		const wantsHome = req.method === 'GET' && pathname === '/' && (req.headers.accept || '').includes('text/html');
		const hasToken = tokenCookie(req) === token || pageUrl.searchParams.get('tkn') === token;
		// No access token: do not forward to serve-web (403 → phone SW "PC not answering").
		if (wantsHome && !hasToken) return serveAuthGate(res);

		let headers = toUpstreamHeaders(req);
		if (isWebviewAsset(pathname)) headers = withToken(headers, token);
		const localWebviews = canServeWebviews(req, selfSigned);
		const webviewHost = req.method === 'GET' && isWebviewHost(pathname);
		const wantsHtml = webviewHost || (req.method === 'GET' && (req.headers.accept || '').includes('text/html'));
		if (wantsHtml) headers['accept-encoding'] = 'identity';

		const upReq = http.request({ host: '127.0.0.1', port: upstreamPort, method: req.method, path: req.url, headers }, async (upRes) => {
			const out = { ...upRes.headers };
			const fixHost = (v) => v.replaceAll(`http://${upHost}`, `${proto}://${host}`).replaceAll(upHost, host);
			if (out.location) out.location = fixHost(out.location);
			if (out['content-security-policy']) {
				out['content-security-policy'] = [].concat(out['content-security-policy']).map(fixHost);
				// handremote at its own address (same host, its own port) opens in the preview.
				const screenOrigin = screen?.frameOrigin(host);
				if (screenOrigin) out['content-security-policy'] = out['content-security-policy'].map((v) => v.replace(/frame-src /, `frame-src ${screenOrigin} `));
			}
			const isHtml = /text\/html/.test(out['content-type'] || '') && !out['content-encoding'];
			if (!isHtml) {
				res.writeHead(upRes.statusCode, out);
				upRes.pipe(res);
				return;
			}
			const chunks = [];
			for await (const c of upRes) chunks.push(c);
			let html = Buffer.concat(chunks).toString('utf8');
			html = html.replaceAll(upHost, host);
			if (upRes.statusCode === 200 && html.includes('vscode-workbench-web-configuration')) {
				noteServedBuild(html, log);
				if (!(await workspaceTrustWanted())) html = disableWorkspaceTrust(html);
				html = useCdnProxy(html, `${proto}://${host}`);
				html = injectLayer(localWebviews ? useLocalWebviews(html, `${proto}://${host}`) : html, await layerVersion());
				// Which phone this page is on: one extension host per phone (proxy/sessions.mjs).
				const phone = phoneCookie(req, proto === 'https');
				if (phone) out['set-cookie'] = [...[].concat(out['set-cookie'] || []), phone];
			}
			if (upRes.statusCode === 200 && webviewHost) {
				html = patchWebviewHost(html);
				// Served for a year as a static file, but what handide adds to it changes.
				out['cache-control'] = 'no-cache';
			}
			delete out['content-length'];
			delete out['transfer-encoding'];
			out['content-length'] = Buffer.byteLength(html);
			res.writeHead(upRes.statusCode, out);
			res.end(html);
		});
		upReq.on('error', (err) => {
			log(`upstream error: ${err.message}`);
			if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
			res.end('handide: editor server not reachable yet, retry in a few seconds.');
		});
		req.pipe(upReq);
	};
	const server = tls ? https.createServer(tls, handler) : http.createServer(handler);

	// WebSockets (extension host, terminals, file system) are passed through byte for byte.
	server.on('upgrade', (req, socket, head) => {
		// The camera is always this PC's, even with another PC picked on the phone.
		if (camera && req.url.split('?')[0] === CAMERA_WS_PATH) return void camera.upgrade(req, socket, head);
		if (devices?.upgrade(req, socket, head, clientBase(req).proto)) return;
		if (ports?.upgrade(req, socket, head)) return;
		if (screen?.upgrade(req, socket, head)) return;
		if (droid?.upgrade(req, socket, head)) return;
		// The page's connections to the editor server: extension hosts outlive a dropped
		// page connection (proxy/sessions.mjs).
		if (sessions?.upgrade(req, socket, head, toUpstreamHeaders(req))) return;
		const upstream = net.connect(upstreamPort, '127.0.0.1', () => {
			const headers = toUpstreamHeaders(req);
			// WebKit can offer legacy x-webkit-deflate-frame, whose negotiation with
			// the editor server fails. Compression is optional: omit unsupported
			// offers so these clients get an uncompressed connection instead.
			const compression = headers['sec-websocket-extensions'];
			if (compression && !/(?:^|,)\s*permessage-deflate\s*(?:;|,|$)/i.test(compression)) delete headers['sec-websocket-extensions'];
			const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
			for (const [k, v] of Object.entries(headers)) {
				for (const value of [].concat(v)) lines.push(`${k}: ${value}`);
			}
			upstream.write(lines.join('\r\n') + '\r\n\r\n');
			if (head?.length) upstream.write(head);
			upstream.pipe(socket);
			socket.pipe(upstream);
		});
		const close = () => {
			upstream.destroy();
			socket.destroy();
		};
		upstream.on('error', close);
		socket.on('error', close);
		upstream.on('close', close);
		socket.on('close', close);
	});

	if (!tls) return server;

	// HTTPS and a redirect share one port: someone typing http://<ip>:<port> on the
	// phone is sent to https:// instead of getting a dead connection. A TLS handshake
	// starts with byte 0x16; anything else is plain HTTP.
	const redirect = http.createServer((req, res) => {
		// The connect page stays on plain http://localhost so the PC browser shows no certificate warning.
		if (isConnectRequest(req)) return serveConnect(req, res);
		res.writeHead(301, { location: `https://${req.headers.host}${req.url}` }).end();
	});
	return net.createServer((socket) => {
		socket.on('error', () => socket.destroy());
		socket.once('data', (first) => {
			socket.pause();
			socket.unshift(first);
			(first[0] === 0x16 ? server : redirect).emit('connection', socket);
			process.nextTick(() => socket.resume());
		});
	});
}

/**
 * Prints how to connect. On the LAN the phone scans the QR code (here, or larger on
 * the connect page); the link carries the token, which VS Code turns into a cookie.
 */
async function printAccess(info, { selfSigned, log }) {
	const page = `http://localhost:${info.port}${CONNECT_PATH}`;
	if (info.local && !info.links.length) {
		log(`  ${info.localUrl}`);
		log(`  Android over USB: adb reverse tcp:${info.port} tcp:${info.port}, then open the link above on the phone.`);
		log('  Drop --local to open it on the LAN with a QR code.');
		return;
	}
	if (!info.links.length) {
		log(`  No LAN address found. On this PC: ${info.localUrl}`);
		return;
	}
	const [primary, ...others] = info.links;
	const qr = await QRCode.toString(primary.url, { type: 'terminal', small: true, errorCorrectionLevel: 'L' });
	process.stdout.write(`
${qr}
`);
	log(`  handide${primary.remote ? primary.public ? ' · public link' : ' · Tailscale' : ''}: ${primary.url}`);
	log('  Scan the QR code to open handide on your phone.');
	if (primary.remote && !primary.public) log('  Works from anywhere while the Tailscale app is on (same account as this PC).');
	for (const o of others) log(`  also: ${o.url}   (${o.label}${primary.remote && !o.remote ? ', same Wi-Fi only' : ''})`);
	log(`  PC setup only (large QR code, not the phone address): ${page}`);
	if (selfSigned && info.links.some((l) => !l.remote)) {
		log('  First visit shows a certificate warning (self-signed, made for this PC):');
		log('    Android Chrome: Advanced → Proceed.  iPhone Safari: Show Details → visit this website.');
		log(`    Certificate SHA-1: ${selfSigned}`);
	}
	log(primary.public
		? '  This link is public and its access token is the key: keep it to yourself (handide --new-token replaces it).'
		: '  The link contains the access token: share it only with your own devices.');
}

async function remoteCommand(log, args) {
	const legacy = args.every((arg, i) => ['--public', '--data-dir'].includes(arg) || args[i - 1] === '--data-dir');
	if (!legacy) {
		return runRemoteSetup({ app: 'handide', defaultPort: 9000, dataDir: defaultDataDir(), args, log: args.includes('--json') ? console.log : log,
			prepare: async (opts) => {
				if (!(await setupRemote({ log, private: !opts.public }))) throw Error('Tailscale sign-in did not finish.');
				await saveRemoteChoice(opts.dataDir, opts.public ? 'public' : 'private');
			},
			publish: (opts) => startTailscale({ port: opts.port, tls: true, log, private: !opts.public, service: opts.service }),
		});
	}
	const pub = args.includes('--public');
	const at = args.indexOf('--data-dir');
	if (at >= 0 && (!args[at + 1] || args[at + 1].startsWith('--'))) throw Error('Missing --data-dir value.');
	const dataDir = at >= 0 ? resolve(args[at + 1]) : defaultDataDir();
	log(`Setting up access from anywhere (Tailscale${pub ? ', public link' : ', own devices only'}). Safe to rerun; finished steps are skipped.`);
	if (!(await setupRemote({ log, private: !pub }))) process.exit(1);
	await saveRemoteChoice(dataDir, pub ? 'public' : 'private');
	if (pub) {
		log('Done. Restart handide: its QR code works at home and outside, nothing to install on the phone.');
		log('The link works from the whole internet and the access token in it is its only lock: keep it to yourself.');
		log('(Own devices only instead: "handide remote".)');
		return;
	}
	const qr = await QRCode.toString(PHONE_APP_URL, { type: 'terminal', small: true, errorCorrectionLevel: 'L' });
	process.stdout.write(`\n${qr}\n`);
	log('Last step, on the phone: scan this QR code, install the Tailscale app,');
	log('sign in with the same account and turn it on.');
	log('Then restart handide: its QR code works at home and outside, for your own devices only.');
	log('(Nothing to install on the phone instead, but open to the whole internet: "handide remote --public".)');
}

async function main() {
	const log = (msg) => process.stdout.write(`[handide] ${String(msg).trimEnd()}\n`);
	if (process.argv[2] === 'remote') return remoteCommand(log, process.argv.slice(3));
	if (process.argv[2] === 'peer') return peerCommand(process.argv.slice(3));
	if (process.argv[2] === 'service') return serviceCommand(process.argv.slice(3, 4), { ...serviceRun(process.argv.slice(4), log), log });
	if (process.argv[2] === 'switch-agent') return switchAgent(process.argv.slice(3));
	if (process.argv[2] === 'camera') return process.exit(await cameraCommand(process.argv.slice(3)));
	const sub = { devices: devicesCommand, ssh: sshCommand, desktop: desktopCommand, switch: switchCommand }[process.argv[2]];
	if (sub) {
		const args = process.argv.slice(3);
		const at = args.indexOf('--data-dir');
		const dataDir = at >= 0 ? resolve(args.splice(at, 2)[1]) : HOME_DIR;
		return sub(args, { dataDir, log, serverPath: fileURLToPath(import.meta.url) });
	}
	const opts = parseArgs(process.argv.slice(2));
	await resolveHome(opts, log);
	CONFIG_PATH = opts.config;
	log(`folder: ${opts.folder}`);
	log(`handide home: ${opts.dataDir}${opts.dataDir === LEGACY_DATA_DIR ? ' (existing data from before the global command; move it to ~/.handide to switch)' : ''}`);
	let upstreamPort = opts.upstream;
	let child;
	let reaper;
	const bridge = createBridge({ token: opts.token });
	const bridgeEnv = await bridge.listen();
	EDITOR.tested = JSON.parse(await readFile(join(LAYER_DIR, 'selectors.json'), 'utf8')).testedWith ?? null;
	bridge.layerRoute('/__handide/editor', async () => ({ ok: true, desktop: EDITOR.desktop, served: EDITOR.served, tested: EDITOR.tested, pinned: EDITOR.pinned }));
	// The layer stepped aside on this phone (layer/mobile.js: standDown): worth a line in the PC's log.
	bridge.layerRoute('/__handide/editor/report', async (body) => {
		log(`phone layout turned off on a phone: ${String(body?.reason ?? 'unknown').slice(0, 200)}; plain VS Code shown there. Run "npm run check".`);
		return { ok: true };
	});

	// Other PCs, and the projects they serve: the companion extension lists them in its
	// Other PCs view. Their files are fetched as they are opened (proxy/projects.mjs),
	// through the bridge's private listener.
	let remoteUrl = null;
	const devices = createDeviceRouter({ token: opts.token, dataDir: opts.dataDir, selfName: os.hostname(), log, remote: () => remoteUrl });
	await devices.refresh();
	await devices.scan();
	if (devices.list().length) log(`other PCs (switch in the phone menu): ${devices.list().map((d) => d.name).join(', ')}`);
	const share = createProjectShare({ token: opts.token, folder: opts.folder, dataDir: opts.dataDir });
	await rememberFolder(opts.dataDir, opts.folder).catch(() => {});
	const relay = createPeerRelay({ devices });
	bridge.route('/peer/', relay.handle);
	bridge.route('/handoff', takeHandoff);
	// The workspace file other PCs used to need, kept with this PC's folder alone for editor
	// URLs that open it (projects.mjs: writeWorkspace).
	let workspace = null;
	let peersSeen = JSON.stringify(await relay.list());
	if (devices.list().length) workspace = await writeWorkspace({ dataDir: opts.dataDir, folder: opts.folder });
	// A PC found or removed, or serving another project: names only, no file listing.
	const watchPeers = setInterval(async () => {
		await devices.refresh();
		const peers = await relay.list();
		if (JSON.stringify(peers) === peersSeen) return;
		peersSeen = JSON.stringify(peers);
		await bridge.call('handide.setPeers', [{ peers }]).catch(() => {}); // the open editor's Other PCs view
	}, 30_000);
	watchPeers.unref();

	if (!upstreamPort) {
		const cli = detectEditorCli(opts.editor);
		EDITOR.cli = cli;
		EDITOR.desktop = editorVersion(cli);
		log(`editor: ${cli} (${EDITOR.desktop})`);
		EDITOR.pinned = await pinnedCommit(opts);
		if (EDITOR.pinned) {
			const have = serverBuild(cli, EDITOR.pinned);
			log(`phone web UI pinned to ${have?.version ? `VS Code ${have.version}` : `build ${EDITOR.pinned.slice(0, 10)}`}${EDITOR.pinned === EDITOR.tested?.commit ? ', the build handide was checked on' : ''}${have ? '' : ' (downloaded on the first page load)'}`);
		} else log('phone web UI: the newest VS Code build serve-web finds (not pinned)');
		stopOrphanedServers(opts.dataDir, log);
		await seedProfile(opts.dataDir, opts.resetProfile, log);
		upstreamPort = await freePort();
		const started = startServeWeb({
			cli,
			port: upstreamPort,
			token: opts.token,
			dataDir: opts.dataDir,
			folder: opts.folder,
			workspace,
			commit: EDITOR.pinned,
			// How agents in the editor's terminals read the other PCs' projects.
			env: { ...bridgeEnv, ...(await peerLauncherEnv(opts.dataDir, fileURLToPath(import.meta.url))) },
			log: (t) => { if (process.env.HANDIDE_VERBOSE) log(t); },
		});
		child = started.child;
		await started.ready;
		reaper = startReaper({ dataDir: opts.dataDir, log });
		// Without a working editor server every page is an error, so handide exits instead
		// and whatever started it (a logon script, a service) starts both again.
		child.on('exit', (code) => {
			log(`editor server exited (code ${code}); stopping handide so it can be started again`);
			process.exit(1);
		});
		watchServeWeb({
			port: upstreamPort,
			token: opts.token,
			onDead: (why) => {
				log(`editor server stopped answering (${why}); stopping handide so it can be started again`);
				process.exit(1); // the 'exit' handler stops the editor server
			},
		});
	}

	const host = opts.host ?? (opts.local ? '127.0.0.1' : '0.0.0.0');
	const onlyLocal = host === '127.0.0.1' || host === 'localhost';
	let tls;
	let selfSigned;
	if (opts.cert && opts.key) tls = { cert: await readFile(opts.cert), key: await readFile(opts.key) };
	else if (!onlyLocal) {
		const cert = await ensureCert(opts.dataDir, lanAddresses().map((a) => a.ip));
		tls = { cert: cert.cert, key: cert.key };
		selfSigned = cert.fingerprint;
	}
	const ports = createPortForwarder({ token: opts.token, log });
	const sessions = createSessionKeeper({ upstreamPort, dataDir: opts.dataDir, log });
	const camera = createCamera({ token: opts.token, log });
	bridge.setAway(sessions.awayPids);
	bridge.layerRoute('/__handide/agent-order', createAgentOrder({ dataDir: opts.dataDir }));
	// Agents still working in a preserved extension host (proxy/sessions.mjs).
	// mine: in an extension host this phone replaced, so this page takes it over at once.
	bridge.layerRoute('/__handide/sessions', async (_, req) => ({ ok: true, agents: await sessions.awayAgents(phoneOf(req)) }));
	bridge.layerRoute('/__handide/sessions/release', async (body) => ({ ok: await sessions.release(String(body?.session ?? '')) }));
	// handremote is told how this handide is reachable: it keeps its SYSTEM helper (lock
	// screen, UAC) off behind a public link. Until the away-from-home link is up, the mode it
	// was asked for (the stricter guess: a public link may already be on its way).
	let remoteMode = opts.remote;
	const screen = createScreenLink({ token: opts.token, remoteMode: () => remoteMode, log });
	const droid = createDroidLink({ token: opts.token, log });
	const push = createPush({ dataDir: opts.dataDir, token: opts.token, log });
	const notificationMail = await createNotificationMail({ dataDir: opts.dataDir });
	bridge.layerRoute('/__handide/notifications/mail', (body, req) => req.method === 'GET' ? notificationMail.status() : req.method === 'POST' ? notificationMail.send(body) : { ok: false, error: 'method-not-allowed' });
	bridge.layerRoute('/__handide/notifications/mail/settings', (body, req) => req.method === 'GET' ? notificationMail.status() : req.method === 'POST' ? notificationMail.save(body) : { ok: false, error: 'method-not-allowed' });
	watchDownloadsForPush({ screen, push, log });
	const nls = createNlsProvider({ dataDir: opts.dataDir, cacheDir: EDITOR.cli ? serveWebCacheDir(EDITOR.cli) : null });
	const server = createProxy({ upstreamPort, log, tls, selfSigned, token: opts.token, bridge, ports, devices, share, sessions, screen, droid, camera, push, nls });
	server.on('error', (err) => {
		if (err.code === 'EADDRINUSE') log(`port ${opts.port} is already in use (another handide?). Stop it or pass --port <n>.`);
		else log(`server error: ${err.message}`);
		process.exit(1); // the 'exit' handler stops the editor server
	});
	let stopRemote;
	let remoteStatus = { code: opts.remote === 'off' ? 'off' : 'pending' };
	const announce = (remote) => {
		CONNECT = { info: accessInfo({ host, port: opts.port, token: opts.token, tls, remote }), selfSigned, remote: remoteStatus };
		printAccess(CONNECT.info, { selfSigned, log }).catch((err) => log(`could not print access info: ${err.message}`));
	};
	// The connect page has no live updates, so it opens once the away-from-home link is settled.
	const openConnect = () => opts.open && openBrowser(`http://localhost:${opts.port}${CONNECT_PATH}`);
	server.listen(opts.port, host, async () => {
		// Proof of life for the service's watchdog: a stuck handide is restarted (service.mjs).
		startHeartbeat({ dataDir: opts.dataDir, url: `${tls ? 'https' : 'http'}://${/^(0\.0\.0\.0|::)$/.test(host) ? '127.0.0.1' : host}:${opts.port}${LAYER_PREFIX}health` });
		log(`mobile VS Code ready. Open on your phone:`);
		announce();
		if (opts.remote === 'off') return openConnect();
		// Tunnels can wait for a one-time approval in the browser, so the LAN QR code comes first.
		await connectRemote(0);
		openConnect();
	});

	// Tailscale may still be connecting when handide starts at logon (or be signed in, or
	// installed, only later): a missing away-from-home address is tried again every 30
	// seconds for 10 minutes, then every 5 minutes, and announced once it works.
	let lastRemoteReason = null;
	async function connectRemote(attempt) {
		const r = opts.remote === 'cloudflare'
			? { ...(await startCloudflare({ port: opts.port, tls, dataDir: opts.dataDir, log })), public: true, changes: true }
			: await startTailscale({ port: opts.port, tls, log, private: opts.remote !== 'public', service: opts.tailscaleService });
		remoteStatus = r.url ? { code: 'ok' } : { code: r.code ?? 'failed', reason: r.reason, hint: r.hint };
		remoteMode = !r.url ? 'off' : opts.remote === 'cloudflare' ? 'cloudflare' : r.public || r.alternates?.some((link) => link.public) ? 'public' : 'private';
		CONNECT.remote = remoteStatus;
		if (r.url) {
			stopRemote = r.stop;
			remoteUrl = r.url;
			if (attempt) log(`Away-from-home link ready (try ${attempt + 1}).`);
			log(r.public
				? `Reachable from anywhere, no app needed on the phone${r.changes ? ' (this address changes on every run)' : ''}. Open on your phone:`
				: 'Reachable from anywhere by devices on your tailnet (Tailscale app on). Open on your phone:');
			announce({ url: r.url, public: r.public, named: r.named, alternates: r.alternates });
			return;
		}
		if (r.reason !== lastRemoteReason) {
			// Said once per reason, not on every try.
			lastRemoteReason = r.reason;
			if (r.reason === 'not installed') log('To use it away from home too: run "handide remote" once, or start with --cloudflare (no account).');
			else log(`Away-from-home link not available (${r.reason})${r.hint ? `: ${r.hint.trim()}` : ''}`);
			if (opts.remote !== 'cloudflare') log('Trying again by itself: every 30 seconds for 10 minutes, then every 5 minutes.');
		}
		if (opts.remote === 'cloudflare') return; // its own tunnel; not retried here
		setTimeout(() => connectRemote(attempt + 1).catch((err) => log(`away-from-home link: ${err.message}`)), attempt < 20 ? 30_000 : 300_000).unref();
	}

	// serve-web spawns its own server process; kill the whole tree so nothing is orphaned.
	const killEditor = () => {
		if (!child || child.exitCode !== null) return;
		if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
		else child.kill('SIGTERM');
	};
	const cleanup = () => {
		reaper?.stop();
		killEditor();
		stopRemote?.();
		stopRemote = undefined;
	};
	const shutdown = () => {
		cleanup();
		server.close();
		process.exit(0);
	};
	process.on('SIGINT', shutdown);
	process.on('SIGTERM', shutdown);
	process.on('SIGHUP', shutdown);
	process.on('exit', cleanup);
}

// Run when executed directly, including through the global `handide` link (a different
// path to the same file), but not when imported by the checks.
const invokedPath = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : null;
if (invokedPath && invokedPath === realpathSync(fileURLToPath(import.meta.url))) {
	main().catch((err) => {
		console.error(`[handide] ${err.message}`);
		process.exit(1);
	});
}
