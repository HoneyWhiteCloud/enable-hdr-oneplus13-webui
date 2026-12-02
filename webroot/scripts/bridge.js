// ============================================================================
// HDR WebUI System & Root Bridge
// ============================================================================
// Consolidates hdrctl.sh interactions, atomic Base64 file persistence, finite
// package/label resolution, system-app discovery, and browser preview mock data.

import { exec, toast as nativeToast } from './assets/kernelsu.js';
import { logger, utf8ToBase64 } from './logger-service.js';

export const MODULE_DIR = '/data/adb/modules/enable-hdr-oneplus13-webui';
export const HDRCTL_PATH = `${MODULE_DIR}/hdrctl.sh`;
export const CACHE_PATH = `${MODULE_DIR}/app_cache.json`;
export const DOWNLOAD_EXPORT_PATH = '/sdcard/Download/hdr-oneplus13-apps.json';

export function isRealDevice() {
  return typeof ksu !== 'undefined' && typeof ksu?.exec === 'function';
}

export function isValidPackageName(value) {
  return typeof value === 'string' &&
    /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(value);
}

export function fallbackAppName(pkg) {
  const tail = String(pkg || '').split('.').pop() || String(pkg || 'App');
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

function withTimeout(promise, ms = 4500) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('TIMEOUT')), ms))
  ]);
}

async function runExec(cmd, opts) {
  try {
    const r = exec(cmd, opts);
    return typeof r?.then === 'function' ? await r : r;
  } catch (error) {
    return { errno: 1, stdout: '', stderr: String(error) };
  }
}

function getPackageManagerBridge() {
  try {
    if (typeof $packageManager !== 'undefined' && $packageManager) {
      return $packageManager;
    }
  } catch (_) {}
  return (typeof window !== 'undefined' && window.$packageManager) || null;
}

// ---------- Demo / Browser Preview Mock State ----------
const DEMO_STATE = {
  configuredMode: 'auto',
  refreshPending: false,
  selected: [
    'tv.danmaku.bili',
    'org.videolan.vlc',
    'app.revanced.android.youtube',
    'com.mxtech.videoplayer.pro',
    'is.xyz.mpv'
  ],
  stockFeature: [
    'tv.danmaku.bili',
    'com.netflix.mediaclient',
    'com.google.android.youtube',
    'com.xingin.xhs',
    'com.sina.weibo',
    'com.tencent.qqlive',
    'com.qiyi.video',
    'com.youku.phone',
    'com.coloros.gallery3d'
  ],
  stockUir: [
    'com.coloros.gallery3d',
    'com.oneplus.gallery',
    'com.google.android.apps.photos',
    'com.tencent.mm',
    'com.autonavi.minimap'
  ],
  userApps: [
    { pkg: 'tv.danmaku.bili', name: '哔哩哔哩' },
    { pkg: 'org.videolan.vlc', name: 'VLC' },
    { pkg: 'app.revanced.android.youtube', name: 'YouTube ReVanced' },
    { pkg: 'com.mxtech.videoplayer.pro', name: 'MX Player Pro' },
    { pkg: 'is.xyz.mpv', name: 'mpv-android' },
    { pkg: 'com.netflix.mediaclient', name: 'Netflix' },
    { pkg: 'com.xingin.xhs', name: '小红书' },
    { pkg: 'com.sina.weibo', name: '微博' },
    { pkg: 'com.tencent.qqlive', name: '腾讯视频' },
    { pkg: 'com.qiyi.video', name: '爱奇艺' },
    { pkg: 'com.youku.phone', name: '优酷视频' },
    { pkg: 'com.ss.android.ugc.aweme', name: '抖音' },
    { pkg: 'com.kuaishou.nebula', name: '快手极速版' },
    { pkg: 'com.adobe.lrmobile', name: 'Lightroom' },
    { pkg: 'com.niksoftware.snapseed', name: 'Snapseed' },
    { pkg: 'org.telegram.messenger', name: 'Telegram' },
    { pkg: 'com.twitter.android', name: 'X' },
    { pkg: 'com.instagram.android', name: 'Instagram' },
    { pkg: 'com.Coolapk.market', name: '酷安' },
    { pkg: 'com.lns103.hdrCapability', name: 'HDR 能力检测' }
  ],
  systemApps: [
    { pkg: 'com.coloros.gallery3d', name: '相册' },
    { pkg: 'com.google.android.youtube', name: 'YouTube' },
    { pkg: 'com.google.android.apps.photos', name: 'Google 相册' },
    { pkg: 'com.heytap.browser', name: '浏览器' },
    { pkg: 'com.coloros.video', name: '视频' }
  ]
};

function buildDemoStatus() {
  const count = DEMO_STATE.selected.length;
  const effective = DEMO_STATE.configuredMode === 'meta' ? 'meta' : 'bind';
  return {
    version: 'v2.1.0',
    configuredMode: DEMO_STATE.configuredMode,
    effectiveMode: effective,
    runtimeMode: count > 0 ? effective : '',
    root: 'KernelSU',
    metaId: 'hybrid-mount',
    featureScheme: count > 0 ? 'hdr_generic_supportApp' : 'inactive',
    uirScheme: count > 0 ? 'app_list' : 'inactive',
    featureSelected: count,
    uirSelected: count,
    stockFeatureCount: DEMO_STATE.stockFeature.length,
    stockUirCount: DEMO_STATE.stockUir.length,
    featureBackupExists: true,
    uirBackupExists: true,
    featureGenerated: count > 0,
    uirGenerated: count > 0,
    featureEffective: true,
    uirEffective: true,
    refreshPending: DEMO_STATE.refreshPending
  };
}

// ---------- Single-Shot Bootstrap ----------
export async function bootstrapBackend() {
  if (!isRealDevice()) {
    let savedSel = DEMO_STATE.selected;
    try {
      const raw = localStorage.getItem('hdr_demo_selected');
      if (raw) savedSel = JSON.parse(raw).filter(isValidPackageName);
      DEMO_STATE.selected = savedSel;
    } catch (_) {}

    const cacheMap = new Map();
    [...DEMO_STATE.userApps, ...DEMO_STATE.systemApps].forEach((a) => {
      cacheMap.set(a.pkg, { name: a.name, timestamp: Date.now() });
    });

    return {
      isDemo: true,
      status: buildDemoStatus(),
      selected: new Set(savedSel),
      stockFeature: new Set(DEMO_STATE.stockFeature),
      stockUir: new Set(DEMO_STATE.stockUir),
      cache: cacheMap,
      cacheWasEmpty: false
    };
  }

  // Run webui-init + cache read in parallel (2 shell invocations total!)
  const [initRes, cacheRes] = await Promise.all([
    runExec(`"${HDRCTL_PATH}" webui-init`),
    runExec(`sh -c 'cat "${CACHE_PATH}" 2>/dev/null || true'`)
  ]);

  let parsedInit = null;
  if (initRes?.errno === 0 && initRes.stdout) {
    try {
      parsedInit = JSON.parse(initRes.stdout.trim());
    } catch (error) {
      logger.error('bootstrap', 'Failed to parse webui-init JSON', { error: String(error) });
    }
  }

  // Fallback if hdrctl webui-init failed
  if (!parsedInit) {
    const [statusRes, listRes] = await Promise.all([
      runExec(`"${HDRCTL_PATH}" status --json`),
      runExec(`sh -c 'cat "${MODULE_DIR}/appList.xml" 2>/dev/null || true'`)
    ]);
    let status = {};
    try { status = JSON.parse((statusRes.stdout || '{}').trim()); } catch (_) {}
    const selected = [];
    for (const line of String(listRes.stdout || '').split('\n')) {
      const m = line.match(/name="([^"]+)"/) || line.match(/<app>([^<]+)<\/app>/);
      if (m && isValidPackageName(m[1].trim())) selected.push(m[1].trim());
    }
    parsedInit = { status, selected, stockFeature: [], stockUir: [] };
  }

  const cache = new Map();
  let cacheWasEmpty = true;
  const rawCache = (cacheRes?.stdout || '').trim();
  if (rawCache) {
    try {
      const obj = JSON.parse(rawCache);
      if (obj && typeof obj === 'object') {
        for (const [pkg, info] of Object.entries(obj)) {
          if (isValidPackageName(pkg) && info && typeof info.name === 'string' && info.name.trim()) {
            cache.set(pkg, {
              name: info.name.trim(),
              timestamp: info.timestamp || Date.now()
            });
          }
        }
        cacheWasEmpty = cache.size === 0;
      }
    } catch (error) {
      logger.warn('cache', 'Corrupt app_cache.json ignored', { error: String(error) });
    }
  }

  return {
    isDemo: false,
    status: parsedInit.status || {},
    selected: new Set((parsedInit.selected || []).filter(isValidPackageName)),
    stockFeature: new Set((parsedInit.stockFeature || []).filter(isValidPackageName)),
    stockUir: new Set((parsedInit.stockUir || []).filter(isValidPackageName)),
    cache,
    cacheWasEmpty
  };
}

// ---------- Package Discovery ----------
function parseMaybeJson(value) {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text) return null;
  try { return JSON.parse(text); } catch (_) { return value; }
}

function packageNameFromInfo(info) {
  if (typeof info === 'string') return info.replace(/^package:/, '').trim();
  if (!info || typeof info !== 'object') return '';
  return String(info.packageName || info.package || info.pkg || '').trim();
}

function labelFromInfo(info, pkg = '') {
  const parsed = parseMaybeJson(info);
  if (!parsed || typeof parsed !== 'object') return '';
  if (typeof parsed.getLabel === 'function') {
    try {
      const val = parsed.getLabel();
      if (val) return String(val).trim();
    } catch (_) {}
  }
  for (const key of ['appLabel', 'label', 'applicationLabel', 'nonLocalizedLabel']) {
    if (typeof parsed[key] === 'string') {
      const val = parsed[key].trim();
      if (val && val !== pkg) return val;
    }
  }
  return '';
}

async function listPmPackages(flag) {
  const cmds = [
    `pm list packages ${flag}`,
    `cmd package list packages ${flag}`,
    `/system/bin/pm list packages ${flag}`,
    `/system/bin/cmd package list packages ${flag}`
  ];
  for (const cmd of cmds) {
    const r = await runExec(cmd);
    if (r.errno === 0 && r.stdout) {
      return r.stdout
        .split('\n')
        .map((line) => line.replace(/^package:/, '').trim())
        .filter(isValidPackageName);
    }
  }
  return [];
}

export async function discoverPackages({ selectedSet, includeSystem = false }) {
  if (!isRealDevice()) {
    const userSet = new Set(DEMO_STATE.userApps.map((a) => a.pkg));
    const sysSet = new Set(DEMO_STATE.systemApps.map((a) => a.pkg));
    const entries = DEMO_STATE.userApps.map((a) => ({
      pkg: a.pkg,
      isSystem: false,
      uninstalled: false
    }));
    if (includeSystem) {
      for (const a of DEMO_STATE.systemApps) {
        if (!userSet.has(a.pkg)) {
          entries.push({ pkg: a.pkg, isSystem: true, uninstalled: false });
        }
      }
    }
    for (const pkg of selectedSet) {
      if (!userSet.has(pkg) && !(includeSystem && sysSet.has(pkg))) {
        const isSys = sysSet.has(pkg);
        entries.push({
          pkg,
          isSystem: isSys,
          uninstalled: !isSys
        });
      }
    }
    return entries;
  }

  let userPkgs = [];
  const listApi = typeof window.listPackages === 'function'
    ? { fn: window.listPackages, owner: window }
    : (typeof window.ksu?.listPackages === 'function'
      ? { fn: window.ksu.listPackages, owner: window.ksu }
      : null);

  if (listApi) {
    try {
      const raw = await withTimeout(Promise.resolve(listApi.fn.call(listApi.owner, 'user')), 5000);
      const parsed = parseMaybeJson(raw);
      if (Array.isArray(parsed)) {
        userPkgs = parsed.map(packageNameFromInfo).filter(isValidPackageName);
      }
    } catch (error) {
      logger.warn('packages', 'listPackages(user) bridge failed; falling back to pm', { error: String(error) });
    }
  }

  if (userPkgs.length === 0) {
    userPkgs = await listPmPackages('-3');
  }

  const uniqueUser = [...new Set(userPkgs)].sort();
  const userSet = new Set(uniqueUser);

  let systemPkgs = [];
  if (includeSystem) {
    if (listApi) {
      try {
        const raw = await withTimeout(Promise.resolve(listApi.fn.call(listApi.owner, 'system')), 5000);
        const parsed = parseMaybeJson(raw);
        if (Array.isArray(parsed)) {
          systemPkgs = parsed.map(packageNameFromInfo).filter(isValidPackageName);
        }
      } catch (_) {}
    }
    if (systemPkgs.length === 0) {
      systemPkgs = await listPmPackages('-s');
    }
  }

  const uniqueSystem = [...new Set(systemPkgs)].filter((p) => !userSet.has(p)).sort();
  const knownInstalled = new Set([...uniqueUser, ...uniqueSystem]);

  const missingSelected = [...selectedSet].filter((pkg) => !knownInstalled.has(pkg));
  let allInstalledSet = knownInstalled;
  if (missingSelected.length > 0 && !includeSystem) {
    const allPkgs = await listPmPackages('');
    if (allPkgs.length > 0) {
      allInstalledSet = new Set(allPkgs);
    }
  }

  const entries = [
    ...uniqueUser.map((pkg) => ({ pkg, isSystem: false, uninstalled: false })),
    ...uniqueSystem.map((pkg) => ({ pkg, isSystem: true, uninstalled: false }))
  ];

  for (const pkg of missingSelected) {
    const installedAsSystem = allInstalledSet.has(pkg);
    entries.push({
      pkg,
      isSystem: installedAsSystem,
      uninstalled: !installedAsSystem
    });
  }

  return entries;
}

// ---------- Finite Label Resolution Pipeline ----------
let aaptPathCache = null;
let aaptDetectPromise = null;

async function ensureAapt() {
  if (aaptPathCache !== null) return aaptPathCache;
  if (!aaptDetectPromise) {
    aaptDetectPromise = (async () => {
      const abiRes = await runExec('getprop ro.product.cpu.abilist || getprop ro.product.cpu.abi');
      const abiStr = (abiRes.stdout || '').toLowerCase();
      const abi = abiStr.includes('arm64') ? 'arm64-v8a' : (abiStr.includes('armeabi-v7a') ? 'armeabi-v7a' : 'arm64-v8a');
      const cand = `${MODULE_DIR}/bin/${abi}/aapt`;
      const check = await runExec(`sh -c '[ -f "${cand}" ] && chmod 0755 "${cand}" 2>/dev/null; [ -x "${cand}" ] && echo ok || (which aapt 2>/dev/null || which aapt2 2>/dev/null || true)'`);
      const out = (check.stdout || '').trim().split('\n')[0];
      aaptPathCache = out === 'ok' ? cand : (out || '');
      return aaptPathCache;
    })().finally(() => { aaptDetectPromise = null; });
  }
  return aaptDetectPromise;
}

async function getKsuBatchLabels(packages) {
  const result = new Map();
  const api = typeof window.getPackagesInfo === 'function'
    ? { fn: window.getPackagesInfo, owner: window }
    : (typeof window.ksu?.getPackagesInfo === 'function'
      ? { fn: window.ksu.getPackagesInfo, owner: window.ksu }
      : null);
  if (!api || packages.length === 0) return result;

  let raw;
  try {
    raw = await withTimeout(Promise.resolve(api.fn.call(api.owner, JSON.stringify(packages))), 5000);
  } catch (_) {
    try {
      raw = await withTimeout(Promise.resolve(api.fn.call(api.owner, packages)), 5000);
    } catch (_) {
      return result;
    }
  }

  const infos = parseMaybeJson(raw);
  if (!Array.isArray(infos)) return result;
  infos.forEach((info, index) => {
    const pkg = packageNameFromInfo(info) || packages[index];
    const label = labelFromInfo(info, pkg);
    if (pkg && label) result.set(pkg, label);
  });
  return result;
}

async function getPmBridgeLabel(pkg) {
  const manager = getPackageManagerBridge();
  if (!manager) return '';

  if (typeof manager.getApplicationLabel === 'function') {
    try {
      const label = await withTimeout(Promise.resolve(manager.getApplicationLabel(pkg)), 3000);
      if (typeof label === 'string' && label.trim() && label.trim() !== pkg) {
        return label.trim();
      }
    } catch (_) {}
  }

  if (typeof manager.getApplicationInfo === 'function') {
    try {
      let raw;
      try {
        raw = await withTimeout(Promise.resolve(manager.getApplicationInfo(pkg)), 3000);
      } catch (_) {
        raw = await withTimeout(Promise.resolve(manager.getApplicationInfo(pkg, 0, 0)), 3000);
      }
      return labelFromInfo(raw, pkg);
    } catch (_) {}
  }
  return '';
}

async function getAaptOrDumpLabel(pkg) {
  if (!isValidPackageName(pkg)) return '';
  try {
    const aapt = await ensureAapt();
    if (aapt) {
      const pathRes = await withTimeout(
        runExec(`sh -c 'pm path "${pkg}" | grep -m 1 "base.apk" | cut -d: -f2'`),
        3000
      );
      const apk = (pathRes.stdout || '').trim();
      if (apk) {
        const dumpRes = await withTimeout(
          runExec(`sh -c '"${aapt}" dump badging "${apk}" 2>/dev/null | grep -m 1 "application-label"'`),
          4500
        );
        const m = (dumpRes.stdout || '').match(/application-label:'([^']+)'/);
        if (m && m[1]) return m[1].trim();
      }
    }
  } catch (_) {}

  try {
    const dump = await withTimeout(runExec(`dumpsys package "${pkg}"`), 3500);
    if (dump.errno === 0 && dump.stdout) {
      const m = dump.stdout.match(/application-label:\s*(.+)/) || dump.stdout.match(/nonLocalizedLabel=([^\n\r]+)/);
      if (m && m[1] && m[1].trim() !== 'null') return m[1].trim();
    }
  } catch (_) {}

  return '';
}

export async function runLabelPipeline(apps, { isCancelled, onResolved }) {
  if (!isRealDevice()) return;

  const candidates = apps.filter((app) => !app.uninstalled && !app.labeled);
  if (candidates.length === 0) return;

  for (let offset = 0; offset < candidates.length; offset += 50) {
    if (isCancelled?.()) return;
    const chunk = candidates.slice(offset, offset + 50);
    const batch = await getKsuBatchLabels(chunk.map((a) => a.pkg));
    for (const app of chunk) {
      const label = batch.get(app.pkg);
      if (label) onResolved(app, label, false);
    }
  }

  const remaining = candidates.filter((app) => !app.labeled);
  let cursor = 0;
  const workerCount = Math.min(4, remaining.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < remaining.length) {
      if (isCancelled?.()) return;
      const app = remaining[cursor++];
      let label = await getPmBridgeLabel(app.pkg);
      if (!label) label = await getAaptOrDumpLabel(app.pkg);
      if (label) onResolved(app, label, false);
      else onResolved(app, fallbackAppName(app.pkg), true);
    }
  });
  await Promise.all(workers);
}

// ---------- Serialized Atomic Writers ----------
let selectionWriteChain = Promise.resolve();
let rebuildTimer = null;
let cacheSaveLock = false;

async function writeSelectionFilesInternal(pkgs) {
  const safePackages = [...new Set(pkgs.filter(isValidPackageName))].sort();

  if (!isRealDevice()) {
    DEMO_STATE.selected = safePackages;
    try { localStorage.setItem('hdr_demo_selected', JSON.stringify(safePackages)); } catch (_) {}
    return;
  }

  const oldPayload = safePackages.map((pkg) => `<application name="${pkg}"></application>`).join('\n');
  const newPayload = safePackages.map((pkg) => `<app>${pkg}</app>`).join('\n');
  const oldEncoded = utf8ToBase64(oldPayload);
  const newEncoded = utf8ToBase64(newPayload);
  const targetOld = `${MODULE_DIR}/appList.xml`;
  const targetNew = `${MODULE_DIR}/appList_new.xml`;

  const command = `sh -c 'set -e
old_tmp="${targetOld}.tmp.$$"
new_tmp="${targetNew}.tmp.$$"
trap "rm -f \\$old_tmp \\$new_tmp" EXIT
printf "%s" "${oldEncoded}" | base64 -d > "$old_tmp"
printf "%s" "${newEncoded}" | base64 -d > "$new_tmp"
chmod 0644 "$old_tmp" "$new_tmp"
mv -f "$old_tmp" "${targetOld}"
mv -f "$new_tmp" "${targetNew}"
trap - EXIT'`;

  const result = await runExec(command);
  if (!result || result.errno !== 0) {
    throw new Error(result?.stderr || 'selection write failed');
  }
}

export function queueSelectionWrite(pkgs) {
  const snapshot = [...pkgs];
  selectionWriteChain = selectionWriteChain
    .catch(() => {})
    .then(() => writeSelectionFilesInternal(snapshot));
  return selectionWriteChain;
}

export function scheduleXmlRebuild(onStatusUpdate) {
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(async () => {
    rebuildTimer = null;
    try {
      await selectionWriteChain.catch(() => {});
      const status = await rebuildXmlNow();
      onStatusUpdate?.(status);
    } catch (error) {
      logger.error('rebuild', 'Scheduled XML rebuild failed', { error: String(error) });
    }
  }, 650);
}

export async function flushSelectionAndRebuild(pkgs) {
  if (rebuildTimer) {
    clearTimeout(rebuildTimer);
    rebuildTimer = null;
  }
  await queueSelectionWrite(pkgs);
  return rebuildXmlNow();
}

export async function saveLabelCache(cacheMap) {
  if (!isRealDevice() || cacheSaveLock) return;
  cacheSaveLock = true;
  try {
    const obj = {};
    for (const [pkg, info] of cacheMap.entries()) {
      if (isValidPackageName(pkg) && info?.name) {
        obj[pkg] = { name: info.name, timestamp: info.timestamp || Date.now() };
      }
    }
    const encoded = utf8ToBase64(JSON.stringify(obj));
    const cmd = `sh -c 'tmp="${CACHE_PATH}.tmp.$$"
if printf "%s" "${encoded}" | base64 -d > "$tmp"; then
  chmod 0644 "$tmp" && mv -f "$tmp" "${CACHE_PATH}"
else
  rm -f "$tmp" 2>/dev/null || true
  exit 1
fi'`;
    await runExec(cmd);
  } catch (error) {
    logger.warn('cache', 'Failed to persist app_cache.json', { error: String(error) });
  } finally {
    cacheSaveLock = false;
  }
}

// ---------- Module Operations ----------
export async function fetchStatus() {
  if (!isRealDevice()) return buildDemoStatus();
  const res = await runExec(`"${HDRCTL_PATH}" status --json`);
  if (!res || res.errno !== 0) {
    throw new Error(res?.stderr || 'status --json failed');
  }
  return JSON.parse((res.stdout || '{}').trim());
}

export async function rebuildXmlNow() {
  if (!isRealDevice()) return buildDemoStatus();
  const res = await runExec(`"${HDRCTL_PATH}" rebuild`);
  const status = await fetchStatus();
  if (res?.errno !== 0 && status.featureScheme !== 'hdr_generic_global') {
    throw new Error(res?.stderr || 'hdrctl rebuild failed');
  }
  return status;
}

export async function setMountMode(mode) {
  const valid = ['auto', 'meta', 'bind'].includes(mode) ? mode : 'auto';
  if (!isRealDevice()) {
    DEMO_STATE.configuredMode = valid;
    return buildDemoStatus();
  }
  const res = await runExec(`"${HDRCTL_PATH}" set-mode ${valid}`);
  if (!res || res.errno !== 0) throw new Error(res?.stderr || 'set-mode failed');
  return fetchStatus();
}

export async function applyNow(pkgs) {
  await flushSelectionAndRebuild(pkgs);
  if (!isRealDevice()) return buildDemoStatus();
  const res = await runExec(`"${HDRCTL_PATH}" apply`);
  if (!res || res.errno !== 0) throw new Error(res?.stderr || 'apply failed');
  return fetchStatus();
}

export async function scheduleSourceRefresh() {
  if (!isRealDevice()) {
    DEMO_STATE.refreshPending = true;
    return buildDemoStatus();
  }
  const res = await runExec(`"${HDRCTL_PATH}" refresh`);
  if (!res || res.errno !== 0) throw new Error(res?.stderr || 'refresh failed');
  return fetchStatus();
}

export async function fetchDiagnosticsReport() {
  if (!isRealDevice()) {
    return `${JSON.stringify(buildDemoStatus(), null, 2)}\n\nMount entries:\n(Browser preview mode — no /proc/self/mountinfo)\n`;
  }
  await logger.flush();
  const res = await runExec(`sh -c '"${HDRCTL_PATH}" status; printf "\\nWebUI session log:\\n"; tail -n 20 "${MODULE_DIR}/webui.log" 2>/dev/null || true'`);
  return (res?.stdout || res?.stderr || 'Diagnostics unavailable').trim();
}

export async function exportListToDownload(jsonText) {
  if (!isRealDevice()) {
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hdr-oneplus13-apps.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return 'hdr-oneplus13-apps.json';
  }

  const encoded = utf8ToBase64(jsonText);
  const cmd = `sh -c 'mkdir -p /sdcard/Download && printf "%s" "${encoded}" | base64 -d > "${DOWNLOAD_EXPORT_PATH}" && chmod 0644 "${DOWNLOAD_EXPORT_PATH}"'`;
  const res = await runExec(cmd);
  if (!res || res.errno !== 0) throw new Error(res?.stderr || 'export failed');
  return DOWNLOAD_EXPORT_PATH;
}

export async function rebootDevice(pkgs) {
  await flushSelectionAndRebuild(pkgs);
  if (!isRealDevice()) return;
  const res = await runExec('svc power reboot || reboot');
  if (res && res.errno !== 0) {
    throw new Error(res.stderr || 'reboot failed');
  }
}

export function triggerNativeToast(msg) {
  if (isRealDevice()) {
    nativeToast(msg);
  }
}
