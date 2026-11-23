import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import { createAssetServer } from '../proxy/assets.mjs';

const dir = await mkdtemp(join(tmpdir(), 'handide-assets-'));
const file = join(dir, 'mobile.js');
const original = await readFile(new URL('../layer/mobile.js', import.meta.url));
await writeFile(file, original);
const serve = createAssetServer();
const server = http.createServer((req, res) => serve(req, res, req.url === '/missing' ? join(dir, 'missing') : file, {
	type: 'text/javascript', privateConfig: req.url === '/config', headers: { 'service-worker-allowed': '/' },
}));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const request = (headers = {}, method = 'GET', path = '/') => new Promise((resolve, reject) => {
	const req = http.request({ host: '127.0.0.1', port: server.address().port, path, method, headers }, (res) => {
		const chunks = [];
		res.on('data', (chunk) => chunks.push(chunk));
		res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
	});
	req.on('error', reject); req.end();
});
try {
	const plain = await request();
	assert.deepEqual(plain.body, original);
	assert.equal(plain.headers['cache-control'], 'no-cache');
	assert.equal(plain.headers['service-worker-allowed'], '/');
	const compressed = await Promise.all(Array.from({ length: 8 }, () => request({ 'accept-encoding': 'gzip, br' })));
	for (const response of compressed) {
		assert.equal(response.headers['content-encoding'], 'br');
		assert.equal(Number(response.headers['content-length']), response.body.length);
		assert.deepEqual(brotliDecompressSync(response.body), original);
	}
	const gzip = await request({ 'accept-encoding': 'br;q=0, gzip' });
	assert.equal(gzip.headers['content-encoding'], 'gzip');
	assert.deepEqual(gunzipSync(gzip.body), original);
	assert.equal((await request({ 'accept-encoding': 'gzip;q=0.1, identity;q=1' })).headers['content-encoding'], undefined);
	assert.equal((await request({ 'accept-encoding': '*;q=0' })).status, 406);
	const etag = compressed[0].headers.etag;
	const unchanged = await request({ 'accept-encoding': 'br', 'if-none-match': `"other", W/${etag}` });
	assert.equal(unchanged.status, 304); assert.equal(unchanged.body.length, 0);
	assert.equal(unchanged.headers.vary, 'Accept-Encoding');
	assert.equal((await request({ 'if-none-match': etag })).status, 200, 'ETags distinguish encodings');
	const head = await request({ 'accept-encoding': 'br' }, 'HEAD');
	assert.equal(head.body.length, 0); assert.equal(Number(head.headers['content-length']), compressed[0].body.length);
	const config = await request({ 'accept-encoding': 'br', 'if-none-match': '*' }, 'GET', '/config');
	assert.equal(config.status, 200); assert.equal(config.headers['cache-control'], 'no-store');
	assert.equal(config.headers.etag, undefined); assert.equal(config.headers['content-encoding'], undefined);
	const updated = Buffer.from(original); updated[0] ^= 1;
	await writeFile(file, updated);
	const changed = await request({ 'accept-encoding': 'br', 'if-none-match': etag });
	assert.equal(changed.status, 200); assert.notEqual(changed.headers.etag, etag);
	assert.deepEqual(brotliDecompressSync(changed.body), updated);
	assert.equal((await request({}, 'POST')).status, 405);
	assert.equal((await request({}, 'GET', '/missing')).status, 404);
	console.log(`PASS: encoding negotiation, concurrent compression, ETag/304, HEAD, private config and file invalidation; mobile.js ${original.length} -> br ${compressed[0].body.length} / gzip ${gzip.body.length} bytes`);
} finally { await new Promise((resolve) => server.close(resolve)); }
