// handdroid (a separate project: a cloud Android emulator's screen, and Run for the Android
// project on this PC) through handide's own address and access token, as the "Android" tile.
// handdroid listens on 127.0.0.1 only and writes its port and a secret to
// ~/.handdroid/endpoint.json; handide relays /__handide/droid/<path> there with that secret.
// Same pattern as screen-link.mjs (handremote).
//
//   phone ── /__handide/droid/api/state ──> handide (token cookie) ──> 127.0.0.1:<port>/api/state
import { readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { join } from 'node:path';

export const DROID_PREFIX = '/__handide/droid';
export const DROID_STATUS = '/__handide/droid-status';
const API = 1; // the handdroid link API this handide speaks
const TOKEN_COOKIE = 'vscode-tkn';

const cookies = (req) => {
	const out = {};
	for (const part of (req.headers.cookie || '').split(';')) {
		const [k, ...v] = part.trim().split('=');
		if (k) out[k] = v.join('=');
	}
	return out;
};

const alive = (pid) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		return err.code === 'EPERM';
	}
};

// Shown in the preview when handdroid is not running: the page itself, not a handide popup.
const OFF_PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><title>handdroid</title>
<body style="font:15px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;padding:24px;box-sizing:border-box;text-align:center">
<div><p style="font-size:40px;margin:0">🤖</p><p><b>handdroid</b> is not running on this PC.</p>
<p style="opacity:.7">Start it with <code>handdroid</code>, or open the Android panel in VS Code.</p></div>`;

export function createDroidLink({ token, log }) {
	const file = join(process.env.HANDDROID_HOME || join(os.homedir(), '.handdroid'), 'endpoint.json');
	const authed = (req) => cookies(req)[TOKEN_COOKIE] === token;

	function endpoint() {
		try {
			const ep = JSON.parse(readFileSync(file, 'utf8'));
			return ep.port && ep.secret && alive(ep.pid) ? ep : null;
		} catch {
			return null;
		}
	}

	function headersFor(req, ep) {
		const headers = { ...req.headers, host: `127.0.0.1:${ep.port}`, 'x-handdroid-secret': ep.secret };
		delete headers.cookie; // handide's access token stays with handide
		for (const k of Object.keys(headers)) if (k.startsWith('x-forwarded-')) delete headers[k];
		return headers;
	}

	const sendJson = (res, status, body) => {
		res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
		res.end(JSON.stringify(body));
	};

	function handle(req, res) {
		const pathname = req.url.split('?')[0];
		if (pathname === DROID_STATUS) {
			if (!authed(req)) return sendJson(res, 403, { ok: false }), true;
			const ep = endpoint();
			sendJson(res, 200, { ok: true, available: !!ep, compatible: !!ep && ep.api === API, version: ep?.version ?? null });
			return true;
		}
		if (pathname !== DROID_PREFIX && !pathname.startsWith(`${DROID_PREFIX}/`)) return false;
		if (!authed(req)) return sendJson(res, 403, { ok: false, error: 'open handide from its link first' }), true;
		// The player uses relative URLs: it must be served from the folder, with the slash.
		if (pathname === DROID_PREFIX) {
			res.writeHead(302, { location: `${DROID_PREFIX}/${req.url.slice(pathname.length)}` });
			res.end();
			return true;
		}
		const ep = endpoint();
		if (!ep) {
			if (pathname === `${DROID_PREFIX}/`) {
				res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
				res.end(OFF_PAGE);
			} else sendJson(res, 502, { ok: false, error: 'handdroid is not running on this PC' });
			return true;
		}
		const path = req.url.slice(DROID_PREFIX.length) || '/';
		const up = http.request({ host: '127.0.0.1', port: ep.port, method: req.method, path, headers: headersFor(req, ep) }, (upRes) => {
			res.writeHead(upRes.statusCode, upRes.headers);
			upRes.pipe(res);
		});
		up.on('error', (err) => {
			log(`handdroid: ${err.message}`);
			if (!res.headersSent) sendJson(res, 502, { ok: false, error: 'handdroid did not answer' });
			else res.destroy();
		});
		req.pipe(up);
		return true;
	}

	/** The screen and event WebSockets. */
	function upgrade(req, socket, head) {
		const pathname = req.url.split('?')[0];
		if (!pathname.startsWith(`${DROID_PREFIX}/`)) return false;
		const ep = authed(req) ? endpoint() : null;
		if (!ep) {
			socket.destroy();
			return true;
		}
		const upstream = net.connect(ep.port, '127.0.0.1', () => {
			const lines = [`${req.method} ${req.url.slice(DROID_PREFIX.length)} HTTP/${req.httpVersion}`];
			for (const [k, v] of Object.entries(headersFor(req, ep))) for (const value of [].concat(v)) lines.push(`${k}: ${value}`);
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
		return true;
	}

	return { handle, upgrade };
}
