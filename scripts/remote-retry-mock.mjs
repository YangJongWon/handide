// Preloaded by check-remote-retry.mjs: Tailscale "still connecting" on the first try only.
import { mock } from 'node:test';

const url = new URL('../proxy/tailscale.mjs', import.meta.url).href;
const real = await import(`${url}?real`);
let tries = 0;
mock.module(url, {
	namedExports: {
		...real,
		startTailscale: async () => (++tries === 1 ? { code: 'not-running', reason: 'state Starting' } : { url: 'https://pc.example.ts.net', public: false, stop() {} }),
	},
});
