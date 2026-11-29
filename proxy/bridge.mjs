// Command bridge: lets the mobile layer run official VS Code commands *with
// arguments* (open this file, open that folder), which keystrokes cannot do.
//
//   layer ──POST /__handide/bridge/call──> proxy ──long-poll──> companion extension
//         <────────── result ─────────────       <── POST result ──
//
// The extension reaches the proxy on a private 127.0.0.1 port with a per-run secret
// (passed as environment variables when the editor server starts), so it never deals
// with the phone-facing HTTPS certificate.
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve, sep, parse as parsePath } from 'node:path';

const readBody = (req, limit = 1 << 20) =>
	new Promise((ok, fail) => {
		let size = 0;
		const chunks = [];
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

const sendJson = (res, status, value) => {
	if (res.destroyed || res.writableEnded) return;
	res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
	res.end(JSON.stringify(value));
};

const cookie = (req, name) => {
	for (const part of (req.headers.cookie || '').split(';')) {
		const [k, ...v] = part.trim().split('=');
		if (k === name) return decodeURIComponent(v.join('='));
	}
	return undefined;
};

export function createBridge({ token, log }) {
	const secret = randomBytes(24).toString('hex');
	const queue = []; // calls waiting for the extension
	const polls = []; // extension long-polls waiting for calls: { res, pid }
	const inflight = new Map(); // id -> { resolve, timer }
	let lastPoll = 0;
	let seq = 0;
	// Extension hosts kept running while their page is away (proxy/sessions.mjs): their
	// companions keep polling, but the phone's calls belong to the page it has open.
	let awayPids = () => new Set();
	const finishCall = (id, result) => {
		const entry = inflight.get(id);
		if (!entry) return;
		inflight.delete(id);
		clearTimeout(entry.timer);
		entry.cleanup?.();
		const index = queue.findIndex((command) => command.id === id);
		if (index >= 0) queue.splice(index, 1);
		entry.resolve(result);
	};
	const timeoutResult = () => ({ ok: false, error: extensionConnected() ? 'timed out' : 'companion extension not connected (is the folder trusted?)' });
	const removePoll = (poll) => {
		clearTimeout(poll.timer);
		const index = polls.indexOf(poll);
		if (index >= 0) polls.splice(index, 1);
	};

	const flush = () => {
		if (!queue.length || !polls.length) return;
		const away = awayPids();
		while (queue.length) {
			// A busy event loop can delay timeout callbacks. Check the deadline again
			// before handing a command to an extension host.
			for (const command of [...queue]) {
				const entry = inflight.get(command.id);
				if (!entry) queue.splice(queue.indexOf(command), 1);
				else if (entry.deadline <= Date.now()) finishCall(command.id, timeoutResult());
			}
			if (!queue.length) return;
			for (const poll of [...polls]) if (poll.res.destroyed || poll.res.writableEnded) removePoll(poll);
			const i = polls.findIndex((p) => !away.has(p.pid));
			if (i < 0) return;
			const poll = polls[i];
			removePoll(poll);
			sendJson(poll.res, 200, queue.splice(0, queue.length));
		}
	};

	function call(command, args = [], timeoutMs = 20_000, { signal } = {}) {
		if (signal?.aborted) return Promise.resolve({ ok: false, error: 'cancelled' });
		const id = `${Date.now().toString(36)}-${++seq}`;
		return new Promise((resolveCall) => {
			const cancel = () => finishCall(id, { ok: false, error: 'cancelled' });
			const timer = setTimeout(() => finishCall(id, timeoutResult()), timeoutMs);
			inflight.set(id, { resolve: resolveCall, timer, deadline: Date.now() + timeoutMs, cleanup: () => signal?.removeEventListener('abort', cancel) });
			signal?.addEventListener('abort', cancel, { once: true });
			queue.push({ id, command, args });
			flush();
		});
	}

	const extensionConnected = () => Date.now() - lastPoll < 35_000;

	/** Requests from the layer (phone). Authenticated like VS Code itself: the token cookie. */
	const allowed = (req) => cookie(req, 'vscode-tkn') === token && req.headers['x-handide'] === '1'; // custom header: no cross-site form/fetch

	async function handleLayer(req, res, pathname) {
		if (!allowed(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' });
		try {
			if (pathname === '/__handide/bridge/call' && req.method === 'POST') {
				const controller = new AbortController();
				const cancel = () => controller.abort();
				res.once('close', cancel);
				try {
					// Phone screenshots are base64 in this JSON request (15MB file max in the layer).
					const { command, args, timeoutMs } = JSON.parse(await readBody(req, 24 << 20));
					if (typeof command !== 'string') return sendJson(res, 400, { ok: false, error: 'command required' });
					// Longer for slow commands (installing an extension), up to 5 minutes.
					const wait = Math.min(Math.max(Number(timeoutMs) || 20_000, 1000), 300_000);
					return sendJson(res, 200, await call(command, Array.isArray(args) ? args : [], wait, { signal: controller.signal }));
				} finally { res.off('close', cancel); }
			}
			const extra = layerRoutes.get(pathname);
			if (extra) return sendJson(res, 200, await extra(req.method === 'POST' ? JSON.parse((await readBody(req)) || '{}') : null, req));
			if (pathname === '/__handide/bridge/status') return sendJson(res, 200, { ok: true, connected: extensionConnected() });
			if (pathname === '/__handide/fs' && req.method === 'GET') {
				const url = new URL(req.url, 'http://x');
				return sendJson(res, 200, await listDir(url.searchParams.get('path') || ''));
			}
			if (pathname === '/__handide/fs/find' && req.method === 'GET') {
				const url = new URL(req.url, 'http://x');
				return sendJson(res, 200, await findFiles(url.searchParams.get('path') || '', url.searchParams.get('q') || ''));
			}
			if (pathname === '/__handide/git' && req.method === 'GET') {
				const url = new URL(req.url, 'http://x');
				return sendJson(res, 200, await gitInfo(url.searchParams.get('path') || ''));
			}
		} catch (err) {
			return sendJson(res, 500, { ok: false, error: err.message });
		}
		sendJson(res, 404, { ok: false, error: 'not found' });
	}

	/** Private listener for the companion extension (127.0.0.1 only, secret header). */
	const routes = []; // [prefix, handler]: more for the extension (and terminals) than calls
	const internal = http.createServer(async (req, res) => {
		if (req.headers['x-handide-secret'] !== secret) return sendJson(res, 403, { error: 'forbidden' });
		const route = routes.find(([prefix]) => req.url.startsWith(prefix));
		if (route) return route[1](req, res);
		const pid = Number(new URL(req.url, 'http://x').searchParams.get('pid')) || null;
		if (!pid || !awayPids().has(pid)) lastPoll = Date.now();
		if (req.url.split('?')[0] === '/next' && req.method === 'GET') {
			const poll = { res, pid };
			polls.push(poll);
			res.once('close', () => removePoll(poll));
			poll.timer = setTimeout(() => {
				if (polls.includes(poll)) {
					removePoll(poll);
					sendJson(res, 200, []);
				}
			}, 25_000);
			flush();
			return;
		}
		if (req.url === '/result' && req.method === 'POST') {
			try {
				const { id, ok, result, error } = JSON.parse(await readBody(req, 24 << 20)); // a gallery image: up to 15MB, base64
				const entry = inflight.get(id);
				if (entry) {
					finishCall(id, entry.deadline <= Date.now() ? timeoutResult() : ok ? { ok: true, result } : { ok: false, error });
				}
				return sendJson(res, 200, { ok: true });
			} catch (err) {
				return sendJson(res, 400, { error: err.message });
			}
		}
		sendJson(res, 404, { error: 'not found' });
	});

	async function listen() {
		await new Promise((ok) => internal.listen(0, '127.0.0.1', ok));
		const { port } = internal.address();
		log?.(`bridge on 127.0.0.1:${port}`);
		return { HANDIDE_BRIDGE_URL: `http://127.0.0.1:${port}`, HANDIDE_BRIDGE_SECRET: secret };
	}

	/** Serves `prefix` on the private listener (same secret) with `handler(req, res)`. */
	const route = (prefix, handler) => routes.push([prefix, handler]);

	const setAway = (fn) => (awayPids = fn);
	/** More layer endpoints, behind the same token check: handler(body) -> JSON. */
	const layerRoutes = new Map();
	const layerRoute = (path, handler) => layerRoutes.set(path, handler);

	const close = () => {
		for (const id of [...inflight.keys()]) finishCall(id, { ok: false, error: 'bridge closed' });
		for (const poll of [...polls]) { removePoll(poll); sendJson(poll.res, 200, []); }
		if (internal.listening) internal.close();
	};
	return { call, handleLayer, listen, route, extensionConnected, setAway, layerRoute, close };
}

/**
 * Directory listing for the drawer's folder picker. Same reach as VS Code itself
 * (the token already grants a terminal on this PC). Empty path = roots (drives on Windows).
 */
// Folders the drawer's search does not go into: dependencies, build output, caches.
// Folders the drawer's search does not go into: dependencies, version control, caches.
// Build output (build, out, dist) is searched: an .apk or a PDF made there is often what
// the phone wants.
const FIND_SKIP = new Set(['node_modules', '.git', '.svn', '.hg', '__pycache__', '.venv', 'venv', '.next', '.nuxt', '.gradle', '.idea', '.cache', '.npm-cache', 'AppData', '$Recycle.Bin']);

/**
 * What the drawer's find box asks for, under `path`:
 *  - a name, or part of one: files and folders whose name contains it, nearest first
 *    (breadth-first, at most 200 matches, 20 000 folders or 4 seconds);
 *  - a path ("popshower/drawings/out/drawings.pdf", / or \): that file or folder, or while
 *    it is still being typed, what in its folder starts with the last part; then, if none,
 *    anything whose path below `path` contains it.
 */
export async function findFiles(path, q) {
	const needle = q.trim().replace(/\\/g, '/').replace(/^\.?\/+/, '').toLowerCase();
	if (!path || !needle) return { ok: true, matches: [], done: true };
	const root = resolve(path);
	const relOf = (full) => full.slice(root.length + 1);
	const entry = (dir, d) => {
		const full = join(dir, d.name);
		return { name: d.name, path: full, dir: d.isDirectory(), rel: relOf(full) };
	};
	if (needle.includes('/')) {
		const cut = needle.lastIndexOf('/');
		const folder = resolve(root, needle.slice(0, cut));
		const rest = needle.slice(cut + 1);
		if (folder === root || folder.startsWith(root + sep)) {
			const entries = await readdir(folder, { withFileTypes: true }).catch(() => null);
			if (entries) {
				// The exact name first, then what starts with what is typed, then what contains it.
				const rank = (n) => (n === rest ? 0 : n.startsWith(rest) ? 1 : n.includes(rest) ? 2 : 3);
				const found = entries.map((d) => entry(folder, d)).filter((m) => rank(m.name.toLowerCase()) < 3);
				found.sort((a, b) => rank(a.name.toLowerCase()) - rank(b.name.toLowerCase()) || a.name.localeCompare(b.name));
				if (found.length) return { ok: true, matches: found.slice(0, 200), done: true };
			}
		}
	}
	const byPath = needle.includes('/');
	const matches = [];
	const queue = [root];
	const until = Date.now() + 4000;
	let folders = 0;
	while (queue.length && matches.length < 200 && folders < 20000 && Date.now() < until) {
		const dir = queue.shift();
		folders++;
		const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
		for (const d of entries) {
			const m = entry(dir, d);
			const hay = byPath ? m.rel.replace(/\\/g, '/').toLowerCase() : d.name.toLowerCase();
			if (hay.includes(needle)) matches.push(m);
			if (m.dir && !FIND_SKIP.has(d.name) && !d.isSymbolicLink()) queue.push(m.path);
			if (matches.length >= 200) break;
		}
	}
	return { ok: true, matches, done: !queue.length };
}

async function listDir(path) {
	if (!path) {
		if (process.platform === 'win32') {
			const drives = [];
			for (const l of 'CDEFGHIJKLMNOPQRSTUVWXYZ') if (existsSync(`${l}:\\`)) drives.push({ name: `${l}:`, path: `${l}:\\`, dir: true });
			return { ok: true, path: '', parent: null, entries: drives };
		}
		path = '/';
	}
	const abs = resolve(path);
	const entries = [];
	for (const d of await readdir(abs, { withFileTypes: true })) {
		let dir = d.isDirectory();
		if (d.isSymbolicLink()) dir = await stat(join(abs, d.name)).then((s) => s.isDirectory(), () => false);
		entries.push({ name: d.name, path: join(abs, d.name), dir });
	}
	entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) : a.dir ? -1 : 1));
	const root = parsePath(abs).root;
	return { ok: true, path: abs, parent: abs === root ? (process.platform === 'win32' ? '' : null) : dirname(abs), entries };
}

/**
 * Where a folder's project lives besides this PC (the drawer's long-press): the git
 * repository holding it, its branch and remotes, each with a web link when it is a host
 * like GitHub. Read from .git itself, so no git is needed. Credentials in a remote URL
 * are never sent back.
 */
async function gitInfo(path) {
	let dir = resolve(path);
	for (;;) {
		const git = join(dir, '.git');
		const s = await stat(git).catch(() => null);
		if (s) {
			// A worktree or submodule: .git is a file naming the real one, whose config may be shared (commondir).
			let gitDir = git;
			if (s.isFile()) gitDir = resolve(dir, (await readFile(git, 'utf8')).replace(/^gitdir:\s*/, '').trim());
			const common = await readFile(join(gitDir, 'commondir'), 'utf8').then((c) => resolve(gitDir, c.trim()), () => gitDir);
			const config = await readFile(join(common, 'config'), 'utf8').catch(() => '');
			const head = await readFile(join(gitDir, 'HEAD'), 'utf8').catch(() => '');
			const remotes = [];
			for (const m of config.matchAll(/^\s*\[remote\s+"([^"]+)"\]([^[]*)/gm)) {
				const url = /^\s*url\s*=\s*(.+?)\s*$/m.exec(m[2])?.[1];
				if (url) remotes.push({ name: m[1], url: withoutCredentials(url), web: webUrl(url) });
			}
			remotes.sort((a, b) => (a.name === 'origin' ? -1 : b.name === 'origin' ? 1 : 0));
			return { ok: true, path: resolve(path), root: dir, branch: /^ref: refs\/heads\/(.+)/.exec(head.trim())?.[1] ?? null, remotes };
		}
		const up = dirname(dir);
		if (up === dir) return { ok: true, path: resolve(path), root: null, branch: null, remotes: [] };
		dir = up;
	}
}

const withoutCredentials = (url) => url.replace(/^(https?:\/\/)[^@/]+@/i, '$1');

/** https://host/owner/repo for git@host:owner/repo.git, ssh://, https:// (null for a local path). */
function webUrl(url) {
	const m = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/i.exec(url);
	if (!m || /^file:/i.test(url) || !m[1].includes('.')) return null;
	return `https://${m[1]}/${m[2]}`;
}
