// Tailscale not ready when handide starts (logon): the away-from-home address is tried
// again, said once, and announced when it works. Starts the real server on a spare port
// with startTailscale replaced (scripts/remote-retry-mock.mjs). About 40 s.
// Run: node scripts/check-remote-retry.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dataDir = await mkdtemp(join(tmpdir(), 'handide-retry-'));
const folder = await mkdtemp(join(tmpdir(), 'handide-retry-folder-'));
const child = spawn(process.execPath, ['--experimental-test-module-mocks', '--no-warnings', '--import', './scripts/remote-retry-mock.mjs', 'proxy/server.mjs', folder, '--port', '9189', '--data-dir', dataDir, '--new-token'], { cwd: root, windowsHide: true });
let out = '';
child.stdout.on('data', (c) => (out += c));
child.stderr.on('data', (c) => (out += c));
const waitFor = async (re, ms) => {
	const until = Date.now() + ms;
	while (!re.test(out) && Date.now() < until && child.exitCode === null) await new Promise((r) => setTimeout(r, 500));
	return re.test(out);
};
try {
	assert.ok(await waitFor(/Away-from-home link not available \(state Starting\)/, 60_000), `first try failed and said so\n${out.slice(-2000)}`);
	assert.match(out, /Trying again by itself/);
	assert.ok(await waitFor(/Away-from-home link ready \(try 2\)/, 45_000), `second try 30 s later worked\n${out.slice(-2000)}`);
	assert.match(out, /Reachable from anywhere by devices on your tailnet/);
	assert.match(out, /https:\/\/pc\.example\.ts\.net\/\?tkn=/);
	assert.equal(out.match(/Away-from-home link not available/g).length, 1, 'said once, not on every try');
	console.log('PASS: Tailscale not ready at start: handide tried again after 30 s and announced the address');
} finally {
	if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
	else child.kill();
}
