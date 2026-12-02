import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 1. Test IconLoader (WebUI X v438 readChunk + wrapInputStream + Base64 + viewport batch)
const iconSourcePath = path.join(root, 'webroot', 'scripts', 'icon-loader.js');
let iconSource = fs.readFileSync(iconSourcePath, 'utf8');
iconSource = iconSource.replace(/^import .*;\r?\n/gm, '');
iconSource = iconSource.replace('export const iconLoader = new IconLoader();', '');
const iconPrelude = `
const logger = { debug() {}, info() {}, warn() {}, error() {} };
`;
const iconModUrl = `data:text/javascript;base64,${Buffer.from(
  `${iconPrelude}\n${iconSource}`
).toString('base64')}`;
const { IconLoader } = await import(iconModUrl);
const loader = new IconLoader();

const pngText = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAA=';
const direct = await loader.convertWebUIXIcon(pngText);
if (direct.conversion !== 'base64' || direct.url !== `data:image/png;base64,${pngText}`) {
  throw new Error('WebUI X Base64 result was not normalized');
}

const javaStream = { toString: () => 'java.io.ByteArrayInputStream@deadbeef' };
loader.getWrapInputStream = async () => async (stream) => {
  if (stream !== javaStream) throw new Error('InputStream proxy was replaced');
  return { arrayBuffer: async () => Uint8Array.from([0x89, 0x50, 0x4e, 0x47]).buffer };
};
const streamed = await loader.convertWebUIXIcon(javaStream);
if (streamed.conversion !== 'input-stream-wrapper' || streamed.url !== 'data:image/png;base64,iVBORw==') {
  throw new Error('WebUI X InputStream result was not wrapped');
}

let directRead = 0;
let directClosed = false;
const webuix438Stream = {
  readChunk() {
    directRead += 1;
    return directRead === 1 ? '[137,80,78,71]' : null;
  },
  close() { directClosed = true; }
};
const directStream = await loader.convertWebUIXIcon(webuix438Stream);
if (
  directStream.conversion !== 'input-stream-direct' ||
  directStream.url !== 'data:image/png;base64,iVBORw==' ||
  !directClosed
) {
  throw new Error('WebUI X v438 readChunk stream was not converted directly');
}

if (loader.normalizeIconString(javaStream.toString()) !== '') {
  throw new Error('Java object descriptor was incorrectly accepted as Base64');
}

const requestedPackages = [];
const containers = Array.from({ length: 16 }, (_, index) => ({
  dataset: index === 0 ? { uninstalled: '1' } : {},
  querySelector: (sel) => (sel === '.loader'
    ? { classList: { add() {} } }
    : { getAttribute: () => `test.package.${index}` }),
  getBoundingClientRect: () => ({ top: 100000, bottom: 100100 })
}));

const viewportLoader = new IconLoader();
viewportLoader.getPackageManagerBridge = () => ({ getApplicationIcon() {} });
viewportLoader.loadIcons = (packageName) => {
  requestedPackages.push(packageName);
  return Promise.resolve();
};

globalThis.window = {
  innerHeight: 800,
  addEventListener() {},
  removeEventListener() {}
};
globalThis.document = {
  documentElement: { clientHeight: 800, lang: 'en' },
  querySelectorAll: () => containers,
  addEventListener() {},
  removeEventListener() {}
};
globalThis.IntersectionObserver = undefined;
const originalSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = () => 0;
viewportLoader.setupIconIntersectionObserver();
globalThis.setTimeout = originalSetTimeout;

// Index 0 is uninstalled (skipped), indices 1..11 (11 packages) are queued in first batch (< 12)
if (requestedPackages.length !== 11 || requestedPackages.includes('test.package.0')) {
  throw new Error(`Unexpected first viewport fallback batch: ${JSON.stringify(requestedPackages)}`);
}

// 2. Test i18n key parity across zh-Hans, zh-Hant, and en
const i18nPath = path.join(root, 'webroot', 'scripts', 'i18n.js');
const i18nSource = fs.readFileSync(i18nPath, 'utf8');
const i18nModUrl = `data:text/javascript;base64,${Buffer.from(
  `${i18nSource}\nexport const __DICT = DICT;`
).toString('base64')}`;
const { __DICT } = await import(i18nModUrl);

const baseKeys = Object.keys(__DICT['zh-Hans']).sort();
for (const locale of ['zh-Hant', 'en']) {
  const localeKeys = Object.keys(__DICT[locale]).sort();
  const missing = baseKeys.filter((k) => !localeKeys.includes(k));
  const extra = localeKeys.filter((k) => !baseKeys.includes(k));
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(`i18n key mismatch in ${locale}: missing=${missing.join(',')} extra=${extra.join(',')}`);
  }
}

// Verify all data-i18n* keys referenced in index.html exist in DICT
const html = fs.readFileSync(path.join(root, 'webroot', 'index.html'), 'utf8');
const attrMatches = [...html.matchAll(/data-i18n(?:-(?:placeholder|aria))?="([^"]+)"/g)];
for (const [, key] of attrMatches) {
  if (!(key in __DICT['zh-Hans'])) {
    throw new Error(`Missing i18n key "${key}" referenced in index.html`);
  }
}

console.log('WebUI X icon conversion & i18n parity tests passed');
