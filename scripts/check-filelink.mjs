#!/usr/bin/env node
// Files to the phone and links for others (proxy/filelink.mjs, proxy/ipa.mjs), offline:
//   - an .ipa's bundle id, version and name, from a binary and an XML Info.plist
//   - /__handide/download wants the token and sends the file as an attachment (an .apk
//     with Android's install type)
//   - a link serves its file without the token; an expired id does not
//   - an iOS install link: only over HTTPS; its page has the itms-services Install button
//     and its manifest.plist names the app and the .ipa's URL
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFileLinks } from '../proxy/filelink.mjs';
import { ipaInfo } from '../proxy/ipa.mjs';

const FIX = fileURLToPath(new URL('./fixtures/', import.meta.url));
const want = { bundleId: 'com.example.handide-check', version: '1.2.3', title: '테스트 앱' };
assert.deepEqual(await ipaInfo(join(FIX, 'test-app.ipa')), want);
assert.deepEqual(await ipaInfo(join(FIX, 'test-app-xml.ipa')), want);
console.log('PASS: .ipa info from a binary and an XML Info.plist');

const token = 'check-token';
const links = createFileLinks({ token });
const server = http.createServer((req, res) => links.handle(req, res) || res.writeHead(404).end());
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const dir = mkdtempSync(join(tmpdir(), 'hd-filelink-'));
const apk = join(dir, 'app-debug.apk');
writeFileSync(apk, 'PK fake apk');
const cookie = { cookie: `vscode-tkn=${token}` };
const post = (body, headers = {}) => fetch(`${base}/__handide/filelink`, { method: 'POST', headers: { ...cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }).then((r) => r.json());

try {
	assert.equal((await fetch(`${base}/__handide/download?path=${encodeURIComponent(apk)}`)).status, 403, 'download without the token');
	const d = await fetch(`${base}/__handide/download?path=${encodeURIComponent(apk)}`, { headers: cookie });
	assert.equal(d.status, 200);
	assert.equal(d.headers.get('content-type'), 'application/vnd.android.package-archive');
	assert.match(d.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''app-debug\.apk$/);
	assert.equal(await d.text(), 'PK fake apk');
	console.log('PASS: download wants the token; an .apk goes as an attachment with the install type');

	assert.equal((await fetch(`${base}/__handide/filelink`, { method: 'POST', body: '{}' })).status, 403, 'a link without the token');
	const l = await post({ paths: [apk] });
	assert.ok(l.ok && l.qr.includes('<svg'), JSON.stringify(l));
	const got = await fetch(l.url.replace(/^https?:\/\/[^/]+/, base));
	assert.equal(got.status, 200);
	assert.equal(await got.text(), 'PK fake apk');
	assert.equal((await fetch(`${base}/__handide/f/not-a-link/`)).status, 404);
	console.log('PASS: a link serves its file without the token; an unknown id does not');

	const ipa = join(FIX, 'test-app.ipa');
	const plain = await post({ paths: [ipa], ios: true });
	assert.equal(plain.code, 'https', 'iOS install over plain http');
	const ios = await post({ paths: [ipa], ios: true }, { 'x-forwarded-proto': 'https' });
	assert.ok(ios.ok && /^https:\/\/127\.0\.0\.1:\d+\/__handide\/f\/[\w-]+\/$/.test(ios.url), ios.url);
	assert.deepEqual(ios.ios, want);
	const path = new URL(ios.url).pathname;
	const page = await fetch(`${base}${path}`, { headers: { 'x-forwarded-proto': 'https' } }).then((r) => r.text());
	assert.ok(page.includes(`itms-services://?action=download-manifest&amp;url=${encodeURIComponent(`${ios.url}manifest.plist`)}`), page);
	const manifest = await fetch(`${base}${path}manifest.plist`, { headers: { 'x-forwarded-proto': 'https' } }).then((r) => r.text());
	assert.ok(manifest.includes('<string>com.example.handide-check</string>') && manifest.includes('<string>1.2.3</string>') && manifest.includes('<string>테스트 앱</string>'), manifest);
	assert.ok(manifest.includes(`<string>${ios.url}0/test-app.ipa</string>`), manifest);
	assert.equal((await post({ paths: [apk], ios: true }, { 'x-forwarded-proto': 'https' })).code, 'not-ipa');
	console.log('PASS: iOS install link: HTTPS only, Install button, manifest with the app and its .ipa URL');
} finally {
	server.close();
}
