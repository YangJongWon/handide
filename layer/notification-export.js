// The download and SMTP attachment use the same complete, plain-text report.
export function notificationReport(entries, generatedAt = new Date()) {
	if (!Array.isArray(entries) || !entries.length || entries.length > 100) throw new Error('invalid-history');
	const rows = entries.map((n) => {
		if (!n || typeof n.text !== 'string' || !Number.isFinite(n.at) || Math.abs(n.at) > 8.64e15 || (n.detail != null && typeof n.detail !== 'string')) throw new Error('invalid-history');
		return `[${new Date(n.at).toISOString()}] ${n.text}${n.detail ? `\n${n.detail}` : ''}`;
	});
	const stamp = generatedAt.toISOString();
	const text = `handide notification history\nExported: ${stamp}\nEntries: ${rows.length}\n\n${rows.join('\n\n')}\n`;
	if (new TextEncoder().encode(text).length > 800_000) throw new Error('history-too-large');
	return { filename: `handide-notifications-${stamp.replace(/[:.]/g, '-')}.txt`, text };
}
