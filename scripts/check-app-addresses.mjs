import assert from 'node:assert/strict';
import { accessInfo, connectJson, renderConnectPage } from '../proxy/connect.mjs';
import { configuredAppAddress, namedAppUrl, preferAppAddress } from '../proxy/app-address.mjs';
import { personalTailnetOwner } from '../proxy/tailscale.mjs';

assert.equal(personalTailnetOwner({ Self: { UserID: 123 } }), 123);
assert.equal(personalTailnetOwner({ Self: { UserID: 123, Tags: ['tag:handapps'] } }), null);
assert.equal(personalTailnetOwner({ Self: { UserID: 0 } }), null);
assert.equal(personalTailnetOwner({ Self: {} }), null);
assert.equal(personalTailnetOwner(null), null);

const route = { Handlers: { '/': { Proxy: 'https+insecure://127.0.0.1:9000' } } };
const serviceRoutes = {
	Services: { 'svc:handide': { Web: { 'handide.tail123.ts.net:443': route } } },
	Web: { 'desktop.tail123.ts.net:443': route }, AllowFunnel: { 'desktop.tail123.ts.net:443': true },
};
const configuredOptions = { app: 'handide', dnsName: 'desktop.tail123.ts.net', port: 9000, tls: {}, serveStatus: serviceRoutes };
const ownHealth = { status: 204, app: 'handide', instance: 'this-run' };
const readyService = await configuredAppAddress(configuredOptions, async () => ownHealth);
assert.equal(readyService.named, true);
assert.equal(readyService.alternates[0].public, true); // Public legacy entry still keeps the stricter helper policy.
const pendingService = await configuredAppAddress(configuredOptions, async () => null);
assert.equal(pendingService.namedPending, true);
assert.equal(pendingService.public, true);
const independentService = await configuredAppAddress({ ...configuredOptions, serveStatus: { Services: serviceRoutes.Services } }, async () => ownHealth);
assert.equal(independentService.named, true);
assert.deepEqual(independentService.alternates, []); // Does not require ownership of the PC's :443 endpoint.
assert.equal(await configuredAppAddress({ ...configuredOptions, port: 9001 }, async () => ownHealth), null);
assert.equal(await configuredAppAddress({ ...configuredOptions, serveStatus: {} }, async () => { throw Error('must not probe an unconfigured Service'); }), null);

assert.equal(namedAppUrl('desktop.tail123.ts.net.', 'svc:handide'), 'https://handide.tail123.ts.net');
assert.equal(namedAppUrl('desktop.tail123.ts.net', 'handremote'), 'https://handremote.tail123.ts.net');
assert.equal(namedAppUrl('desktop.local', 'handide'), null);
for (const name of ['../handide', 'UPPER', '', '-bad', 'bad-', 'a'.repeat(64)]) assert.throws(() => namedAppUrl('desktop.tail123.ts.net', name));
for (const app of ['handide', 'handremote']) {
	const legacy = { url: 'https://desktop.tail123.ts.net:9443', public: true, stop() {} };
	const options = { app, dnsName: 'desktop.tail123.ts.net', port: 9100, tls: {}, legacy };
	const good = { status: 204, app, instance: 'this-process' };
	const calls = [];
	const named = await preferAppAddress(options, async (url, opts) => { calls.push({ url, opts }); return good; });
	assert.equal(named.url, `https://${app}.tail123.ts.net`);
	assert.equal(named.public, false);
	assert.equal(named.stop, legacy.stop);
	assert.deepEqual(named.alternates.map((link) => link.url), [legacy.url]);
	assert.equal(named.alternates[0].public, true); // Caller retains the stricter public helper policy.
	assert.equal(calls[0].opts.local, true);
	assert.equal(calls[1].opts, undefined); // Named endpoint always uses certificate validation.
	for (const response of [null, { ...good, status: 403 }, { ...good, app: 'other' }, { ...good, instance: 'another-PC' }, { ...good, instance: undefined }]) {
		assert.equal(await preferAppAddress(options, async (_, opts) => opts?.local ? good : response), legacy);
	}
	assert.equal(await preferAppAddress(options, async (_, opts) => opts?.local ? null : good), legacy);
	assert.equal(await preferAppAddress(options, async () => { throw new Error('DNS or TLS failure'); }), legacy);
}
const info = accessInfo({ host: '127.0.0.1', port: 9000, token: 'test-only', tls: {}, remote: {
	url: 'https://handide.tail123.ts.net', named: true, public: false,
	alternates: [{ url: 'https://desktop.tail123.ts.net', public: true, remote: true, label: 'Previous link' }],
} });
assert.match(info.links[0].url, /^https:\/\/handide\./);
assert.match(info.links[0].label, /Tailscale.*주 접속/);
assert.equal(info.links[1].remote, true);
assert.equal(info.links[1].public, true);
const json = await connectJson(info, { folder: 'C:\\project' });
assert.ok(json.links.every((link) => new URL(link.url).searchParams.get('folder') === '/C:/project'));
const html = await renderConnectPage(info);
assert.match(html, /handide · 개발 환경/);
assert.match(html, /주 접속은 Tailscale/);
assert.ok(!html.includes('https://localhost:9000/?tkn='));
console.log('PASS: app names, exact backend identity, TLS policy, unavailable endpoint fallback, independent links, QR and Tailscale-first connection page');
