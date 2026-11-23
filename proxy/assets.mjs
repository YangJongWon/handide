// Layer assets: reuse file reads and compressed representations, revalidate browser
// copies with ETags. The small LRU bounds retained memory even for arbitrary paths.
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { brotliCompress, gzip, constants } from 'node:zlib';

const compressBr = promisify(brotliCompress);
const compressGzip = promisify(gzip);
const MAX_BYTES = 8 << 20;
const MAX_ENTRIES = 32;

function encodingFor(header, compressible) {
	const weights = new Map();
	for (const item of (header || '').toLowerCase().split(',')) {
		const [name, ...params] = item.trim().split(';');
		const q = params.find((p) => p.trim().startsWith('q='));
		const weight = q ? Number(q.trim().slice(2)) : 1;
		weights.set(name, Number.isFinite(weight) && weight >= 0 && weight <= 1 ? weight : 0);
	}
	const weight = (name) => weights.get(name) ?? (name === 'identity' ? (weights.get('*') === 0 ? 0 : 1) : weights.get('*') ?? 0);
	return (compressible ? ['br', 'gzip', 'identity'] : ['identity'])
		.filter((name) => weight(name) > 0).sort((a, b) => weight(b) - weight(a))[0];
}

export function createAssetServer() {
	const cache = new Map();
	let bytes = 0;
	const forget = (file) => {
		const entry = cache.get(file);
		if (entry) bytes -= entry.bytes;
		cache.delete(file);
	};
	const trim = () => {
		while (bytes > MAX_BYTES || cache.size > MAX_ENTRIES) forget(cache.keys().next().value);
	};
	async function load(file) {
		const info = await stat(file);
		if (!info.isFile()) throw Object.assign(new Error('not a file'), { code: 'ENOENT' });
		const signature = `${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
		let entry = cache.get(file);
		if (entry?.signature === signature) {
			cache.delete(file); cache.set(file, entry);
			return entry.ready;
		}
		forget(file);
		entry = { signature, bytes: 0, variants: new Map() };
		cache.set(file, entry);
		entry.ready = readFile(file).then((body) => {
			entry.body = body;
			entry.hash = createHash('sha256').update(body).digest('hex');
			entry.bytes = body.length;
			if (cache.get(file) === entry) { bytes += body.length; trim(); }
			return entry;
		}).catch((err) => { if (cache.get(file) === entry) forget(file); throw err; });
		trim();
		return entry.ready;
	}
	return async function serveAsset(req, res, file, { type, privateConfig = false, headers = {} }) {
		if (req.method !== 'GET' && req.method !== 'HEAD') {
			res.writeHead(405, { allow: 'GET, HEAD' }).end(); return;
		}
		try {
			// Personal configuration is read afresh and never retained in either cache.
			const entry = privateConfig ? { body: await readFile(file), variants: new Map() } : await load(file);
			const encoding = encodingFor(req.headers['accept-encoding'], !privateConfig && entry.body.length >= 1024 && /^(text\/|application\/(javascript|json|manifest\+json))/.test(type));
			if (!encoding) { res.writeHead(406, { vary: 'Accept-Encoding' }).end(); return; }
			const etag = privateConfig ? null : `"${entry.hash}-${encoding}"`;
			const out = { 'content-type': type, 'cache-control': privateConfig ? 'no-store' : 'no-cache', vary: 'Accept-Encoding', ...headers };
			if (etag) out.etag = etag;
			if (encoding !== 'identity') out['content-encoding'] = encoding;
			if (etag && (req.headers['if-none-match'] || '').split(',').some((tag) => tag.trim() === '*' || tag.trim().replace(/^W\//, '') === etag)) {
				res.writeHead(304, out).end(); return;
			}
			let body = entry.body;
			if (encoding !== 'identity') {
				if (!entry.variants.has(encoding)) {
					const pending = (encoding === 'br' ? compressBr(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }) : compressGzip(body))
					.then((compressed) => {
						entry.bytes += compressed.length;
						if (cache.get(file) === entry) { bytes += compressed.length; trim(); }
						return compressed;
					}).catch((err) => { entry.variants.delete(encoding); throw err; });
					entry.variants.set(encoding, pending);
				}
				body = await entry.variants.get(encoding);
			}
			res.writeHead(200, { ...out, 'content-length': body.length });
			res.end(req.method === 'HEAD' ? undefined : body);
		} catch (err) {
			forget(file);
			res.writeHead(err.code === 'ENOENT' || err.code === 'ENOTDIR' ? 404 : 500).end();
		}
	};
}
