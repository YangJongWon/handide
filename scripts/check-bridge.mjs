#!/usr/bin/env node
import assert from 'node:assert/strict';
import http from 'node:http';
import { createBridge } from '../proxy/bridge.mjs';

const bridge = createBridge({ token: 'bridge-regression-test', log: () => {} });
const own = await bridge.listen();
const headers = { 'x-handide-secret': own.HANDIDE_BRIDGE_SECRET };
const next = () => fetch(`${own.HANDIDE_BRIDGE_URL}/next?pid=1`, { headers, signal: AbortSignal.timeout(2000) }).then((r) => r.json());
const reply = (id, result = 'done') => fetch(`${own.HANDIDE_BRIDGE_URL}/result`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ id, ok: true, result }) }).then((r) => r.json());
let requestRead, responseClosed;
const server = http.createServer((req, res) => {
	if (req.headers['x-test-cancel']) {
		req.once('end', () => setImmediate(() => requestRead()));
		res.once('close', () => responseClosed());
	}
	void bridge.handleLayer(req, res, '/__handide/bridge/call');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
try {
	const expired = await Promise.all([1, 2, 3].map(() => bridge.call('expired', [], 20)));
	assert.ok(expired.every((result) => !result.ok));
	let live = bridge.call('live', [], 2000);
	let delivered = await next();
	assert.deepEqual(delivered.map((command) => command.command), ['live'], 'expired commands must never be delivered after reconnect');
	await reply(delivered[0].id);
	assert.deepEqual(await live, { ok: true, result: 'done' });
	console.log('PASS: 3 expired commands removed; a live command still completes');

	const cancelled = new AbortController();
	const abandoned = bridge.call('abandoned', [], 2000, { signal: cancelled.signal });
	cancelled.abort();
	assert.deepEqual(await abandoned, { ok: false, error: 'cancelled' });
	live = bridge.call('after-cancel', [], 2000);
	delivered = await next();
	assert.deepEqual(delivered.map((command) => command.command), ['after-cancel']);
	await reply(delivered[0].id); await live;
	assert.equal((await bridge.call('already-cancelled', [], 2000, { signal: cancelled.signal })).error, 'cancelled');
	console.log('PASS: cancelled queued commands are not delivered');

	const consumed = new Promise((resolve) => { requestRead = resolve; });
	const closed = new Promise((resolve) => { responseClosed = resolve; });
	const request = http.request({ hostname: '127.0.0.1', port: server.address().port, path: '/__handide/bridge/call', method: 'POST', headers: { cookie: 'vscode-tkn=bridge-regression-test', 'x-handide': '1', 'x-test-cancel': '1', 'content-type': 'application/json' } });
	request.on('error', () => {});
	request.end(JSON.stringify({ command: 'closed-page', args: [], timeoutMs: 2000 }));
	await consumed;
	request.destroy();
	await closed;
	live = bridge.call('after-http-close', [], 2000);
	delivered = await next();
	assert.deepEqual(delivered.map((command) => command.command), ['after-http-close'], 'closing the phone request cancels its queued command');
	await reply(delivered[0].id); await live;
	console.log('PASS: disconnected phone requests cannot leave queued work behind');

	const inProgress = new AbortController();
	const sent = bridge.call('already-dispatched', [], 2000, { signal: inProgress.signal });
	delivered = await next();
	inProgress.abort();
	assert.equal((await sent).error, 'cancelled');
	await reply(delivered[0].id, 'late-result');
	live = bridge.call('after-late-result', [], 2000);
	delivered = await next();
	assert.deepEqual(delivered.map((command) => command.command), ['after-late-result'], 'a dispatched command is never replayed or retried');
	await reply(delivered[0].id); await live;
	console.log('PASS: late results are ignored; dispatched commands are never replayed');
	const slow = bridge.call('dispatched-timeout', [], 100);
	delivered = await next();
	assert.equal((await slow).ok, false);
	await reply(delivered[0].id, 'too-late');
	live = bridge.call('after-dispatched-timeout', [], 2000);
	delivered = await next();
	assert.deepEqual(delivered.map((command) => command.command), ['after-dispatched-timeout']);
	await reply(delivered[0].id); await live;
	console.log('PASS: an already dispatched timeout is not retried and cannot affect the next call');

	const pending = bridge.call('shutdown', [], 2000);
	bridge.close();
	assert.deepEqual(await pending, { ok: false, error: 'bridge closed' });
	console.log('PASS: shutdown settles pending calls and cleans up timers');
} finally {
	server.closeAllConnections(); server.close(); bridge.close();
}
