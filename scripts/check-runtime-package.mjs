import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { pruneRuntime } from './prune-runtime.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'check-output');
mkdirSync(out, { recursive: true });
const app = join(mkdtempSync(join(out, 'runtime-')), 'stage', 'app');
mkdirSync(app, { recursive: true });
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json')));
const dev = Object.entries(lock.packages).filter(([, pkg]) => pkg.dev).map(([file]) => resolve(root, file));
cpSync(join(root, 'node_modules'), join(app, 'node_modules'), { recursive: true, filter: (file) => !dev.some((dir) => file === dir || file.startsWith(dir + sep)) && relative(root, file).split(sep)[1] !== '.bin' });
const beforeLicenses = [];
function licenses(dir) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const file = join(dir, entry.name);
		if (entry.isDirectory()) licenses(file);
		else if (/^(license|licence|notice|copying)/i.test(entry.name)) beforeLicenses.push(file);
	}
}
licenses(join(app, 'node_modules'));
assert.throws(() => pruneRuntime(root), /staged app/);
const result = pruneRuntime(app);
assert.ok(result.files > 0 && result.bytes > 0);
assert.ok(beforeLicenses.every((file) => existsSync(file)), 'all license and notice files are preserved');
const require = createRequire(join(app, 'package.json'));
for (const name of ['qrcode', 'selfsigned', 'nodemailer']) assert.ok(require.resolve(name).startsWith(join(app, 'node_modules') + sep));
const qr = require('qrcode');
assert.match(await qr.toDataURL('handide runtime check'), /^data:image\/png;base64,/);
assert.match(await qr.toString('handide runtime check', { type: 'svg' }), /<svg/);
const cert = await require('selfsigned').generate([{ name: 'commonName', value: 'localhost' }], { keyType: 'ec', curve: 'P-256', algorithm: 'sha256' });
assert.ok(new X509Certificate(cert.cert).checkPrivateKey(createPrivateKey(cert.private)));
const mail = await require('nodemailer').createTransport({ streamTransport: true, buffer: true }).sendMail({ from: 'sender@example.test', to: 'recipient@example.test', subject: 'test', text: 'runtime check', attachments: [{ filename: 'history.txt', content: 'notification' }] });
assert.match(mail.message.toString(), /history\.txt/);
writeFileSync(join(app, 'verified.json'), JSON.stringify(result));
console.log(`PASS: production dependencies pruned (${result.files} files, ${result.bytes} bytes); PNG/SVG QR, TLS certificate, email attachment and ${beforeLicenses.length} license/notice files verified`);
