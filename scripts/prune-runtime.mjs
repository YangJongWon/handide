// Only prune staged dependency metadata, never the development installation.
// Keep all runtime code, package manifests and license/notice files.
import { readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';

export function pruneRuntime(app) {
	const root = resolve(app, 'node_modules');
	const staged = resolve(app);
	if (!staged.split(sep).includes('stage') || basename(staged) !== 'app') throw new Error('pruning requires a staged app directory');
	if (realpathSync(root) !== root) throw new Error('staged dependencies must not be a symlink');
	let files = 0, bytes = 0;
	function walk(dir) {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const file = join(dir, entry.name);
			if (entry.isDirectory()) walk(file);
			else if (entry.isFile() && (/\.d\.[cm]?ts$|\.map$/i.test(entry.name) || /^(readme|changelog|changes|history)(\..*)?$/i.test(entry.name))) {
				// Resolve and check the target within the staging tree before deleting.
				if (!resolve(file).startsWith(root + sep)) throw new Error('dependency path escaped staging');
				files++;
				// Size reporting avoids following directory symlinks (Dirent above).
				const { size } = statSync(file);
				bytes += size;
				rmSync(file);
			}
		}
	}
	walk(root);
	return { files, bytes };
}
