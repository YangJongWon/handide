import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

// Shared by handide sessions using the same home; a read sees another session's save.
export function createAgentOrder({ dataDir }) {
	const file = join(dataDir, 'agent-order.json');
	return async (body, req) => {
		if (req.method === 'GET') {
			try {
				const saved = JSON.parse(await readFile(file, 'utf8'));
				if (valid(saved.ids)) return { ok: true, saved: true, ids: [...new Set(saved.ids)] };
			} catch {}
			return { ok: true, saved: false, ids: [] };
		}
		if (req.method !== 'POST') return { ok: false, error: 'method-not-allowed' };
		if (!valid(body?.ids)) return { ok: false, error: 'invalid-order' };
		const ids = [...new Set(body.ids)];
		const temporary = `${file}.${randomUUID()}.tmp`;
		try {
			await writeFile(temporary, JSON.stringify({ ids }), { mode: 0o600 });
			await rename(temporary, file);
			return { ok: true, saved: true, ids };
		} catch { await unlink(temporary).catch(() => {}); return { ok: false, error: 'save-failed' }; }
	};
}

const valid = (ids) => Array.isArray(ids) && ids.length <= 1000 && ids.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 512);
