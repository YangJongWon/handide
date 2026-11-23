#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { alignMessages, createNlsProvider } from '../proxy/nls.mjs';
import { chromium, webkit, devices } from 'playwright';
import { OUT, ROOT, startProxy, killTree } from '../.claude/skills/mobilize-editor/scripts/lib/proxy.mjs';

assert.deepEqual(alignMessages([['module', ['install', 'cancel', 'trust', 'new']]], ['Install', 'Cancel', 'Trust {0}?', 'New'], { module: { cancel: 'CANCEL', trust: 'Wrong {1}', install: 'INSTALL' } }), ['INSTALL', 'CANCEL', 'Trust {0}?', 'New']);
assert.throws(() => alignMessages([['module', ['extra']]], [], {}), /count mismatch/);
assert.throws(() => alignMessages([], ['missing'], {}), /count mismatch/);
assert.deepEqual(alignMessages([['module', ['trust']]], ['Trust {0} and {1}?'], { module: { trust: '{1}, {0}' } }), ['{1}, {0}']);
console.log('PASS: key order, missing translations, metadata counts and placeholder validation');

mkdirSync(OUT, { recursive: true });
const runDir = mkdtempSync(join(OUT, 'nls-'));
const fakeCommit = 'a'.repeat(40);
const fakeCache = join(runDir, 'fixture-cache');
const fakeData = join(runDir, 'fixture-data');
mkdirSync(join(fakeCache, fakeCommit, 'out'), { recursive: true });
mkdirSync(join(fakeData, 'data'), { recursive: true });
writeFileSync(join(fakeCache, fakeCommit, 'product.json'), JSON.stringify({ version: '1.0.0', commit: fakeCommit }));
writeFileSync(join(fakeCache, fakeCommit, 'out/nls.keys.json'), JSON.stringify([['module', ['install', 'cancel']]]));
writeFileSync(join(fakeCache, fakeCommit, 'out/nls.messages.json'), JSON.stringify(['Install', 'Cancel']));
const fakePack = join(runDir, 'fixture-pack.json');
writeFileSync(fakePack, JSON.stringify({ contents: { module: { cancel: 'CANCEL', install: '</script>\u2028INSTALL' } } }));
writeFileSync(join(fakeData, 'data/languagepacks.json'), JSON.stringify({ test: { translations: { vscode: fakePack } } }));
const fixtureProvider = createNlsProvider({ cacheDir: fakeCache, dataDir: fakeData });
const fixtureScript = await fixtureProvider({ commit: fakeCommit, version: '1.0.0', locale: 'test-region' });
assert.ok(!fixtureScript.includes('</script>'));
const fixtureContext = {};
vm.createContext(fixtureContext); vm.runInContext(fixtureScript, fixtureContext);
assert.deepEqual(Array.from(fixtureContext._VSCODE_NLS_MESSAGES), ['</script>\u2028INSTALL', 'CANCEL']);
assert.equal(fixtureContext._VSCODE_NLS_LANGUAGE, 'test');
assert.equal(await fixtureProvider({ commit: fakeCommit, version: '2.0.0', locale: 'test' }), null);
console.log('PASS: keyed file provider, locale fallback, version guard and safe script encoding');
const commit = JSON.parse(readFileSync(join(ROOT, 'layer/selectors.json'), 'utf8')).testedWith.commit;
const cacheDir = join(process.env.VSCODE_CLI_DATA_DIR || join(OUT, 'cli'), 'serve-web');
const dataArg = process.argv.indexOf('--data-dir');
const sourceData = dataArg >= 0 ? process.argv[dataArg + 1] : process.env.HANDIDE_HOME || join(ROOT, '.handide-data');
if (!existsSync(join(cacheDir, commit, 'out/nls.keys.json')) || !existsSync(join(sourceData, 'data/languagepacks.json'))) {
 console.log('SKIP: installed-build language checks need a downloaded web build and language packs (--data-dir selects their handide home)');
 if (process.argv.includes('--browser')) throw Error('browser checks require an installed web build and language packs');
 process.exit(0);
}
const defaults = JSON.parse(readFileSync(join(cacheDir, commit, 'out/nls.messages.json'), 'utf8'));
const version = JSON.parse(readFileSync(join(cacheDir, commit, 'product.json'), 'utf8')).version;
const dataDir = join(runDir, 'data');
mkdirSync(join(dataDir, 'data'), { recursive: true });
// Use actual installed packs read-only; the registry is private to this check.
const packs = JSON.parse(readFileSync(join(sourceData, 'data/languagepacks.json'), 'utf8'));
writeFileSync(join(dataDir, 'data/languagepacks.json'), JSON.stringify(packs));
const nls = createNlsProvider({ cacheDir, dataDir });
const evaluated = (script) => { const context = {}; vm.createContext(context); vm.runInContext(script, context); return context; };
const expect = {
 ja: { title: /信頼/, install: /インストール/, cancel: /キャンセル/ },
 ko: { title: /신뢰/, install: /설치/, cancel: /취소/ },
};
const indexes = {
 title: defaults.indexOf('Do you trust the publisher "{0}"?'),
 install: defaults.indexOf('Trust Publisher & &&Install'),
 cancel: defaults.indexOf('Cancel'),
};
assert.ok(Object.values(indexes).every((index) => index >= 0));
const expected = {};
for (const locale of ['ja', 'ko']) {
 const context = evaluated(await nls({ commit, version, locale: `${locale}-${locale === 'ja' ? 'jp' : 'kr'}` }));
 const messages = context._VSCODE_NLS_MESSAGES;
 assert.equal(messages.length, defaults.length);
 for (const [key, index] of Object.entries(indexes)) assert.match(messages[index], expect[locale][key]);
 assert.equal(context._VSCODE_NLS_LANGUAGE, locale);
 expected[locale] = Object.fromEntries(Object.entries(indexes).map(([key, index]) => [key, messages[index]]));
 console.log(`PASS: ${locale}: ${messages.length} aligned messages; publisher trust, install and cancel are correct`);
}
assert.equal(await nls({ commit, version: '0.0.0', locale: 'ja' }), null);
assert.equal(await nls({ commit: '../bad', version, locale: 'ja' }), null);
assert.equal(await nls({ commit, version, locale: 'not-installed' }), null);
console.log('PASS: unknown versions, invalid paths and unavailable locales cannot supply an incompatible bundle');
if (!process.argv.includes('--browser')) process.exit(0);

let proxy, browser;
try {
 proxy = await startProxy({ runDir, serverCommit: commit });
 const engine = process.argv.includes('--webkit') ? 'webkit' : 'chromium';
 browser = await ({ chromium, webkit })[engine].launch();
 const { defaultBrowserType, ...device } = devices['iPhone 14'];
 for (const locale of ['ja', 'ko']) {
  const context = await browser.newContext({ ...device, locale: locale === 'ja' ? 'ja-JP' : 'ko-KR' });
  const page = await context.newPage();
  await page.goto(proxy.url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForSelector('.monaco-workbench', { timeout: 120_000 });
  const actual = await page.evaluate((indexes) => ({ language: globalThis._VSCODE_NLS_LANGUAGE, count: globalThis._VSCODE_NLS_MESSAGES?.length, labels: Object.fromEntries(Object.entries(indexes).map(([key, index]) => [key, globalThis._VSCODE_NLS_MESSAGES?.[index]])) }), indexes);
  assert.equal(actual.language, locale);
  assert.equal(actual.count, defaults.length);
  assert.deepEqual(actual.labels, expected[locale]);
  // Exercise actual VS Code UI with these messages, without installing anything.
  await page.keyboard.press('F1');
  await page.locator('.quick-input-widget').waitFor();
  await page.screenshot({ path: join(runDir, `${engine}-${locale}.png`) });
  await page.keyboard.press('Escape');
  console.log(`PASS: ${engine}/${locale}: workbench loaded the aligned module and rendered its command UI`);
  await context.close();
 }
 console.log('artifacts: '+runDir);
} finally { await browser?.close(); killTree(proxy?.child); }
