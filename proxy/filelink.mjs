// Files of this PC for the phone and for others:
//   /__handide/download?path=…  the file itself to the phone (the access token, as for VS Code)
//   /__handide/filelink         a link for others: /__handide/f/<id>/ opens without the
//                               token, so the id is the only key. It names only the files
//                               picked, and stops working after 24 hours (or when handide
//                               restarts: kept in memory).
// An .ipa link can be an iOS install link: /__handide/f/<id>/ shows an Install button
// (itms-services) and /__handide/f/<id>/manifest.plist describes the app. iOS installs over
// HTTPS with a certificate it trusts only (the ts.net address), and only an .ipa signed for
// that device (ad hoc or enterprise) installs.
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import QRCode from 'qrcode';
import { ipaInfo } from './ipa.mjs';

export const FILELINK_PATH = '/__handide/filelink';
const DOWNLOAD_PATH = '/__handide/download';
const LINK_PREFIX = '/__handide/f/';
const TTL_MS = 24 * 60 * 60 * 1000;
// The name as the gallery saved it: "2026-11-27T01-02-03-456Z-sketch.ino" → "sketch.ino".
const shownName = (name) => name.replace(/^\d{4}-\d\d-\d\dT[\d-]+Z-/, '');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TEXT = 'text/plain; charset=utf-8';
const TYPES = {
	png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', pdf: 'application/pdf',
	txt: TEXT, md: TEXT, log: TEXT, ino: TEXT, json: 'application/json', zip: 'application/zip',
	// Android offers to install it on download only with this type.
	apk: 'application/vnd.android.package-archive', aab: 'application/octet-stream', ipa: 'application/octet-stream',
};
const typeOf = (name) => TYPES[name.split('.').pop().toLowerCase()] || 'application/octet-stream';

const tokenCookie = (req) => {
	for (const part of (req.headers.cookie || '').split(';')) {
		const [k, ...v] = part.trim().split('=');
		if (k === 'vscode-tkn') return v.join('=');
	}
	return null;
};

async function readJson(req) {
	let size = 0;
	const chunks = [];
	for await (const c of req) {
		size += c.length;
		if (size > 64 << 10) throw new Error('too large');
		chunks.push(c);
	}
	return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

const send = (res, status, body) => {
	res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
	res.end(JSON.stringify(body));
};

async function sendFile(res, path, name, disposition) {
	const s = await stat(path).catch(() => null);
	if (!s?.isFile()) return res.writeHead(404, { 'content-type': TEXT }).end('not found');
	res.writeHead(200, {
		'content-type': typeOf(name),
		'content-length': s.size,
		'content-disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(name)}`,
		'cache-control': 'private, no-store',
		'x-robots-tag': 'noindex',
	});
	createReadStream(path).pipe(res);
}

export function createFileLinks({ token, log }) {
	const links = new Map(); // id → { files: [{ path, name, size }], expires, ios? }
	const sweep = () => {
		for (const [id, l] of links) if (l.expires < Date.now()) links.delete(id);
	};
	const origin = (req) => `${req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')}://${req.headers.host}`;

	/** A new link for these files (absolute paths); with ios, an install link for one .ipa. */
	async function create(req, res) {
		if (tokenCookie(req) !== token) return send(res, 403, { ok: false, error: 'forbidden' });
		let body;
		try {
			body = await readJson(req);
		} catch {
			return send(res, 400, { ok: false, error: 'bad request' });
		}
		const files = [];
		for (const p of Array.isArray(body.paths) ? body.paths.slice(0, 50) : []) {
			const abs = resolve(String(p));
			const s = await stat(abs).catch(() => null);
			if (s?.isFile()) files.push({ path: abs, name: basename(abs), size: s.size });
		}
		if (!files.length) return send(res, 400, { ok: false, error: 'no files' });
		let ios = null;
		if (body.ios) {
			if (files.length !== 1 || !/\.ipa$/i.test(files[0].name)) return send(res, 400, { ok: false, error: 'one .ipa file', code: 'not-ipa' });
			if (!origin(req).startsWith('https://')) return send(res, 400, { ok: false, error: 'iOS installs over HTTPS only', code: 'https' });
			try {
				ios = await ipaInfo(files[0].path);
			} catch (err) {
				return send(res, 400, { ok: false, error: err.message, code: 'bad-ipa' });
			}
		}
		sweep();
		const id = randomBytes(18).toString('base64url');
		const expires = Date.now() + TTL_MS;
		links.set(id, { files, expires, ios });
		const url = `${origin(req)}${LINK_PREFIX}${id}/`;
		const qr = await QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
		log?.(`${ios ? `iOS install link for ${ios.title} ${ios.version}` : `file link for ${files.length} file(s)`}, until ${new Date(expires).toLocaleString()}`);
		return send(res, 200, { ok: true, url, qr, expires, count: files.length, ios });
	}

	/** /__handide/f/<id>/ (one file: the file; several: a list; an .ipa: Install), …/<n>, …/manifest.plist. */
	async function serve(req, res, rest) {
		const [id, n] = rest.split('/');
		const link = links.get(id);
		if (!link || link.expires < Date.now()) {
			res.writeHead(404, { 'content-type': TEXT, 'cache-control': 'no-store' });
			return res.end('This link has expired. / 만료된 링크입니다.');
		}
		const base = `${origin(req)}${LINK_PREFIX}${id}/`;
		if (link.ios && n === 'manifest.plist') {
			const { bundleId, version, title } = link.ios;
			res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-store' });
			return res.end(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>items</key><array><dict>
<key>assets</key><array><dict><key>kind</key><string>software-package</string><key>url</key><string>${esc(`${base}0/${encodeURIComponent(shownName(link.files[0].name))}`)}</string></dict></array>
<key>metadata</key><dict><key>bundle-identifier</key><string>${esc(bundleId)}</string><key>bundle-version</key><string>${esc(version)}</string><key>kind</key><string>software</string><key>title</key><string>${esc(title)}</string></dict>
</dict></array></dict></plist>
`);
		}
		const page = (body) => {
			res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' });
			res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>handide</title>
<body style="font:16px/1.6 system-ui,sans-serif;max-width:32em;margin:24px auto;padding:0 16px">${body}</body>`);
		};
		if (link.ios && (n === undefined || n === '')) {
			const { title, version, bundleId } = link.ios;
			const install = `itms-services://?action=download-manifest&url=${encodeURIComponent(`${base}manifest.plist`)}`;
			return page(`<h1 style="font-size:22px;margin:0 0 4px">${esc(title)}</h1><p style="margin:0 0 16px;color:#666">${esc(version)} · ${esc(bundleId)}</p>
<p><a href="${esc(install)}" style="display:inline-block;padding:12px 22px;border-radius:12px;background:#0a84ff;color:#fff;text-decoration:none;font-weight:600">Install / 설치</a></p>
<p><a href="0/${esc(encodeURIComponent(shownName(link.files[0].name)))}">${esc(shownName(link.files[0].name))}</a></p>`);
		}
		const index = n === undefined || n === '' ? (link.files.length === 1 ? 0 : -1) : Number(n);
		if (index === -1) {
			return page(`<ul style="padding-left:20px">${link.files.map((f, i) => `<li><a href="${i}">${esc(shownName(f.name))}</a> <small>${Math.max(1, Math.round(f.size / 1024))} KB</small></li>`).join('')}</ul>`);
		}
		const f = Number.isInteger(index) ? link.files[index] : null;
		if (!f) return res.writeHead(404).end();
		const name = shownName(f.name);
		// Text and pictures open in the browser; an app or an archive downloads.
		return sendFile(res, f.path, name, /^(text|image)\/|pdf|json/.test(typeOf(name)) ? 'inline' : 'attachment');
	}

	/** The phone's own download of a file of this PC (the access token, as for the editor). */
	async function download(req, res) {
		if (tokenCookie(req) !== token) return res.writeHead(403, { 'content-type': TEXT }).end('forbidden');
		const path = new URL(req.url, 'http://x').searchParams.get('path');
		if (!path) return res.writeHead(400, { 'content-type': TEXT }).end('path required');
		const abs = resolve(path);
		return sendFile(res, abs, basename(abs), 'attachment');
	}

	return {
		handle(req, res) {
			const pathname = req.url.split('?')[0];
			if (pathname === FILELINK_PATH && req.method === 'POST') return void create(req, res).catch((err) => send(res, 500, { ok: false, error: err.message })), true;
			if (pathname === DOWNLOAD_PATH && req.method === 'GET') return void download(req, res).catch(() => res.writeHead(500).end()), true;
			if (pathname.startsWith(LINK_PREFIX) && req.method === 'GET') return void serve(req, res, pathname.slice(LINK_PREFIX.length)).catch(() => res.writeHead(500).end()), true;
			return false;
		},
	};
}
