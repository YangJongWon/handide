import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import nodemailer from 'nodemailer';
import { notificationReport } from '../layer/notification-export.js';

export const singleEmail = (value) => typeof value === 'string' && value.length <= 254 && /^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(value);

// Credentials stay on this PC. The phone only receives public settings and whether
// a password is saved, never the saved password itself.
export async function createNotificationMail({ dataDir, createTransport = nodemailer.createTransport }) {
	const file = join(dataDir, 'notification-mail.json');
	let settings = await readFile(file, 'utf8').then(JSON.parse).catch(() => ({}));
	if (!settings || typeof settings !== 'object' || Array.isArray(settings)) settings = {};
	let sending = false;
	let saving = false;
	const configured = () => !!(settings.host && settings.port && singleEmail(settings.from) && settings.user && settings.password);
	const status = () => ({ ok: true, configured: configured(), host: settings.host || '', port: settings.port || 465, secure: settings.secure !== false, from: settings.from || '', user: settings.user || '', passwordSet: !!settings.password });

	async function save(body) {
		if (saving) return { ok: false, error: 'busy' };
		if (!body || typeof body.host !== 'string' || !/^[a-zA-Z0-9.-]{1,253}$/.test(body.host) || !Number.isInteger(body.port) || body.port < 1 || body.port > 65535 || typeof body.secure !== 'boolean' || !singleEmail(body.from) || typeof body.user !== 'string' || !body.user.trim() || body.user.length > 254) return { ok: false, error: 'invalid-settings' };
		const password = body.password === '' && settings.password ? settings.password : body.password;
		if (typeof password !== 'string' || !password || password.length > 1024) return { ok: false, error: 'password-required' };
		const next = { host: body.host, port: body.port, secure: body.secure, from: body.from, user: body.user.trim(), password };
		saving = true;
		try {
			await writeFile(`${file}.tmp`, JSON.stringify(next, null, '\t'), { mode: 0o600 });
			await rename(`${file}.tmp`, file);
			settings = next;
			return status();
		} catch {
			return { ok: false, error: 'save-failed' };
		} finally { saving = false; }
	}

	async function send(body) {
		if (sending) return { ok: false, error: 'busy' };
		if (!configured()) return { ok: false, error: 'not-configured' };
		if (!singleEmail(body?.to)) return { ok: false, error: 'invalid-recipient' };
		let report;
		try { report = notificationReport(body.entries); } catch (err) { return { ok: false, error: err.message }; }
		sending = true;
		let transport;
		try {
			transport = createTransport({
				host: settings.host, port: settings.port, secure: settings.secure,
				requireTLS: !settings.secure,
				auth: { user: settings.user, pass: settings.password },
				connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
				disableFileAccess: true, disableUrlAccess: true,
			});
			const info = await transport.sendMail({
				from: { address: settings.from, name: 'handide' }, to: [{ address: body.to }],
				subject: 'handide notification history',
				text: 'The notification history exported from handide is attached.',
				attachments: [{ filename: report.filename, content: report.text, contentType: 'text/plain; charset=utf-8' }],
			});
			return info.accepted?.length && !info.rejected?.length ? { ok: true } : { ok: false, error: 'recipient-rejected' };
		} catch (err) {
			// SMTP errors can include server responses; expose codes, never credentials.
			return { ok: false, error: err.code === 'EAUTH' ? 'authentication-failed' : 'send-failed' };
		} finally {
			try { transport?.close?.(); } finally { sending = false; }
		}
	}
	return { status, save, send };
}
