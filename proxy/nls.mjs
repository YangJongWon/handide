// Never execute a pre-indexed translation bundle from the CDN. Its message order
// can differ from the served web build even when the URL names that exact commit.
// Join the build's keys to the installed language pack instead, as VS Code's Node
// host does. Missing keys (or changed placeholders) retain the build's English.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const placeholders = (text) => [...new Set(text.match(/\{\d+\}/g) || [])].sort().join(',');

export function alignMessages(keys, defaults, contents) {
	if (!Array.isArray(keys) || !Array.isArray(defaults) || !defaults.every((value) => typeof value === 'string')) throw new Error('invalid NLS metadata');
	const messages = [];
	for (const entry of keys) {
		if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !Array.isArray(entry[1])) throw new Error('invalid NLS keys');
		for (const key of entry[1]) {
			if (typeof key !== 'string') throw new Error('invalid NLS key');
			const original = defaults[messages.length];
			if (typeof original !== 'string') throw new Error('NLS message count mismatch');
			const translated = contents?.[entry[0]]?.[key];
			messages.push(typeof translated === 'string' && translated.length > 0 && placeholders(translated) === placeholders(original) ? translated : original);
		}
	}
	if (messages.length !== defaults.length) throw new Error('NLS message count mismatch');
	return messages;
}

export function createNlsProvider({ cacheDir, dataDir }) {
	return async ({ commit, version, locale }) => {
		if (!cacheDir || !dataDir || !/^[0-9a-f]{40}$/.test(commit) || !/^[\w-]+$/.test(locale)) return null;
		const root = join(cacheDir, commit);
		const product = JSON.parse(await readFile(join(root, 'product.json'), 'utf8'));
		if (product.version !== version || (product.commit && product.commit !== commit)) return null;
		const packs = JSON.parse(await readFile(join(dataDir, 'data', 'languagepacks.json'), 'utf8'));
		let language = locale.toLowerCase();
		while (language && !packs[language]?.translations?.vscode) language = language.includes('-') ? language.slice(0, language.lastIndexOf('-')) : '';
		if (!language) return null;
		const [keys, defaults, pack] = await Promise.all([
			readFile(join(root, 'out', 'nls.keys.json'), 'utf8').then(JSON.parse),
			readFile(join(root, 'out', 'nls.messages.json'), 'utf8').then(JSON.parse),
			readFile(packs[language].translations.vscode, 'utf8').then(JSON.parse),
		]);
		const messages = alignMessages(keys, defaults, pack.contents);
		// Escape HTML-sensitive characters as this may also be inspected or embedded
		// in a document. JSON encoding keeps translated text from becoming script.
		const json = JSON.stringify(messages).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
		return `globalThis._VSCODE_NLS_MESSAGES=${json};globalThis._VSCODE_NLS_LANGUAGE=${JSON.stringify(language)};\n`;
	};
}
