// What iOS needs to install an .ipa over the air: its bundle id, version and name, from
// Payload/<App>.app/Info.plist inside the zip (binary or XML plist). No dependencies: the
// zip's central directory is read from the end of the file, the one entry inflated.
import { open } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';

async function readAt(fh, pos, len) {
	const buf = Buffer.alloc(len);
	const { bytesRead } = await fh.read(buf, 0, len, pos);
	return buf.subarray(0, bytesRead);
}

/** The bytes of the first zip entry whose name matches `re`, or null. */
export async function zipEntry(file, re) {
	const fh = await open(file, 'r');
	try {
		const size = (await fh.stat()).size;
		const tailLen = Math.min(size, 66 * 1024);
		const tail = await readAt(fh, size - tailLen, tailLen);
		let eocd = -1;
		for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
		if (eocd < 0) throw new Error('not a zip file');
		const cdSize = tail.readUInt32LE(eocd + 12);
		const cdOffset = tail.readUInt32LE(eocd + 16);
		if (cdOffset === 0xffffffff) throw new Error('zip64 is not supported');
		const cd = await readAt(fh, cdOffset, cdSize);
		for (let p = 0; p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50; ) {
			const method = cd.readUInt16LE(p + 10);
			const compSize = cd.readUInt32LE(p + 20);
			const nameLen = cd.readUInt16LE(p + 28);
			const extraLen = cd.readUInt16LE(p + 30);
			const commentLen = cd.readUInt16LE(p + 32);
			const local = cd.readUInt32LE(p + 42);
			const name = cd.subarray(p + 46, p + 46 + nameLen).toString('utf8');
			p += 46 + nameLen + extraLen + commentLen;
			if (!re.test(name)) continue;
			const lh = await readAt(fh, local, 30);
			const data = await readAt(fh, local + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28), compSize);
			if (method === 0) return data;
			if (method === 8) return inflateRawSync(data);
			throw new Error(`zip method ${method} is not supported`);
		}
		return null;
	} finally {
		await fh.close();
	}
}

/** A binary plist (bplist00) as a plain object: dicts, arrays, strings, numbers, booleans. */
export function parseBinaryPlist(buf) {
	const t = buf.subarray(buf.length - 32);
	const offSize = t[6];
	const refSize = t[7];
	const count = Number(t.readBigUInt64BE(8));
	const top = Number(t.readBigUInt64BE(16));
	const tableAt = Number(t.readBigUInt64BE(24));
	const uint = (pos, n) => {
		let v = 0;
		for (let i = 0; i < n; i++) v = v * 256 + buf[pos + i];
		return v;
	};
	const offsets = [];
	for (let i = 0; i < count; i++) offsets.push(uint(tableAt + i * offSize, offSize));
	const read = (ref, depth = 0) => {
		if (depth > 64) throw new Error('plist too deep');
		let pos = offsets[ref];
		const marker = buf[pos];
		const kind = marker >> 4;
		let len = marker & 0x0f;
		pos++;
		if (kind === 0) return len === 8 ? false : len === 9 ? true : null;
		if (kind === 1) return uint(pos, 1 << len);
		if (kind === 2) return len === 3 ? buf.readDoubleBE(pos) : buf.readFloatBE(pos);
		if (len === 0x0f && kind !== 3) {
			const m = buf[pos];
			len = uint(pos + 1, 1 << (m & 0x0f));
			pos += 1 + (1 << (m & 0x0f));
		}
		if (kind === 5) return buf.subarray(pos, pos + len).toString('latin1');
		if (kind === 6) return Buffer.from(buf.subarray(pos, pos + len * 2)).swap16().toString('utf16le'); // a copy: swap16 works in place
		if (kind === 4) return buf.subarray(pos, pos + len);
		if (kind === 0xa) return Array.from({ length: len }, (_, i) => read(uint(pos + i * refSize, refSize), depth + 1));
		if (kind === 0xd) {
			const out = {};
			for (let i = 0; i < len; i++) out[read(uint(pos + i * refSize, refSize), depth + 1)] = read(uint(pos + (len + i) * refSize, refSize), depth + 1);
			return out;
		}
		return null;
	};
	return read(top);
}

/** The strings of an XML plist's top dict (enough for the bundle keys). */
function parseXmlPlist(text) {
	const out = {};
	for (const m of text.matchAll(/<key>([^<]+)<\/key>\s*<string>([^<]*)<\/string>/g)) out[m[1]] ??= m[2];
	return out;
}

/** { bundleId, version, title } of an .ipa. */
export async function ipaInfo(file) {
	const raw = await zipEntry(file, /^Payload\/[^/]+\.app\/Info\.plist$/);
	if (!raw) throw new Error('no Payload/<App>.app/Info.plist in this file');
	const plist = raw.subarray(0, 8).toString('latin1') === 'bplist00' ? parseBinaryPlist(Buffer.from(raw)) : parseXmlPlist(raw.toString('utf8'));
	const bundleId = plist.CFBundleIdentifier;
	if (!bundleId) throw new Error('no CFBundleIdentifier');
	return {
		bundleId,
		version: String(plist.CFBundleShortVersionString || plist.CFBundleVersion || '1.0'),
		title: String(plist.CFBundleDisplayName || plist.CFBundleName || bundleId),
	};
}
