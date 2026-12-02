// ============================================================================
// Material Design 3 WebUI — Main State & Keyed DOM Controller
// ============================================================================

import {
  t,
  initI18n,
  applyI18n,
  setLang,
  getLangSetting
} from './i18n.js';
import { logger, clearLogOnStartup } from './logger-service.js';
import { iconLoader } from './icon-loader.js';
import {
  bootstrapBackend,
  discoverPackages,
  runLabelPipeline,
  queueSelectionWrite,
  scheduleXmlRebuild,
  saveLabelCache,
  setMountMode,
  applyNow,
  rebuildXmlNow,
  scheduleSourceRefresh,
  fetchDiagnosticsReport,
  exportListToDownload,
  rebootDevice,
  triggerNativeToast,
  isValidPackageName,
  fallbackAppName
} from './bridge.js';

// ---------- Application State ----------
const state = {
  isDemo: false,
  status: {},
  apps: [],                  // [{ pkg, name, labeled, failed, isSystem, uninstalled, stockHdr, stockUir }]
  appMap: new Map(),         // pkg -> app
  cardNodes: new Map(),      // pkg -> HTMLElement (keyed DOM reuse: zero icon flicker!)
  selected: new Set(),
  stockFeature: new Set(),
  stockUir: new Set(),
  cache: new Map(),
  cacheDirty: false,
  cacheWasEmpty: false,

  // UI filter & sort state
  searchQuery: '',
  activeTab: 'all',          // 'all' | 'selected' | 'stock'
  includeSystem: false,
  sortSelectedFirst: true,
  pinnedOrder: null,         // Captures sort snapshot until user re-sorts

  // Pipeline tracking
  pipelineToken: 0,
  isLoadingPackages: true,
  isResolvingLabels: false
};

const $ = (id) => document.getElementById(id);

// ---------- Theme & Palette Management ----------
const LS_THEME_KEY = 'hdr_webui_theme';
const LS_PALETTE_KEY = 'hdr_webui_palette';

function applyThemeAndPalette(theme, palette) {
  const validTheme = ['auto', 'light', 'dark'].includes(theme) ? theme : 'auto';
  const validPalette = ['indigo', 'emerald', 'amber', 'rose', 'monet'].includes(palette) ? palette : 'indigo';
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isDark = validTheme === 'dark' || (validTheme === 'auto' && prefersDark);

  document.documentElement.setAttribute('data-theme', validTheme);
  document.documentElement.setAttribute('data-resolved-theme', isDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-palette', validPalette);

  try {
    localStorage.setItem(LS_THEME_KEY, validTheme);
    localStorage.setItem(LS_PALETTE_KEY, validPalette);
  } catch (_) {}

  document.querySelectorAll('[data-theme-opt]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeOpt === validTheme);
  });
  document.querySelectorAll('[data-palette-opt]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.paletteOpt === validPalette);
  });
}

async function probeMonetSupport() {
  // Check if host WebView already injected Monet variables or supports mui colors.css
  const rootStyle = getComputedStyle(document.documentElement);
  if (rootStyle.getPropertyValue('--primary').trim()) {
    const swatch = $('monetSwatch');
    if (swatch) swatch.hidden = false;
    return;
  }
  if (state.isDemo) return;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1200);
    const res = await fetch('https://mui.kernelsu.org/internal/colors.css', { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok) {
      const cssText = await res.text();
      if (cssText.includes('--primary')) {
        const style = document.createElement('style');
        style.textContent = cssText;
        document.head.prepend(style);
        const swatch = $('monetSwatch');
        if (swatch) swatch.hidden = false;
      }
    }
  } catch (_) {}
}

// ---------- MD3 Snackbar ----------
let snackbarTimer = null;
let snackbarActionHandler = null;

function showSnackbar(message, { actionLabel = '', onAction = null, duration = 3400, nativeAlso = false } = {}) {
  const bar = $('snackbar');
  const msgEl = $('snackbarMsg');
  const actBtn = $('snackbarAction');
  if (!bar || !msgEl || !actBtn) return;

  if (snackbarTimer) clearTimeout(snackbarTimer);
  msgEl.textContent = message;

  if (actionLabel && typeof onAction === 'function') {
    actBtn.textContent = actionLabel;
    actBtn.hidden = false;
    snackbarActionHandler = onAction;
  } else {
    actBtn.hidden = true;
    snackbarActionHandler = null;
  }

  bar.classList.add('visible');
  if (nativeAlso) triggerNativeToast(message);

  snackbarTimer = setTimeout(() => {
    bar.classList.remove('visible');
  }, duration);
}

// ---------- MD3 Confirmation Dialog ----------
let confirmResolver = null;

function askConfirm({ title, body, okLabel, danger = false }) {
  const overlay = $('confirmOverlay');
  const titleEl = $('confirmTitleEl');
  const bodyEl = $('confirmBodyEl');
  const okBtn = $('confirmOkBtn');
  if (!overlay || !titleEl || !bodyEl || !okBtn) {
    return Promise.resolve(false);
  }

  titleEl.textContent = title;
  bodyEl.textContent = body;
  okBtn.textContent = okLabel || t('confirmOk');
  okBtn.className = danger ? 'md-btn danger' : 'md-btn filled';
  overlay.classList.add('open');
  syncBodyScrollLock();

  return new Promise((resolve) => {
    confirmResolver = resolve;
  });
}

function syncBodyScrollLock() {
  const locked =
    $('controlSheet')?.classList.contains('open') ||
    $('diagOverlay')?.classList.contains('open') ||
    $('transferOverlay')?.classList.contains('open') ||
    $('confirmOverlay')?.classList.contains('open');
  document.body.classList.toggle('modal-open', Boolean(locked));
}

function closeConfirm(result) {
  const overlay = $('confirmOverlay');
  if (overlay) overlay.classList.remove('open');
  syncBodyScrollLock();
  if (confirmResolver) {
    const fn = confirmResolver;
    confirmResolver = null;
    fn(Boolean(result));
  }
}

// ---------- Status Pill & Control Sheet Overview ----------
function renderStatusUI() {
  const s = state.status || {};
  const pill = $('statusPill');
  const pillText = $('statusPillText');
  const selCount = state.selected.size;

  if (pill && pillText) {
    if (s.featureScheme === 'hdr_generic_global') {
      pill.dataset.state = 'ok';
      pillText.textContent = t('statusGlobalHdr');
    } else if (selCount === 0 && !s.featureGenerated && !s.uirGenerated) {
      pill.dataset.state = 'idle';
      pillText.textContent = t('statusIdle');
    } else if (s.featureEffective && s.uirEffective && (s.featureGenerated || s.uirGenerated)) {
      pill.dataset.state = 'ok';
      const activeBackend = s.runtimeMode || s.effectiveMode || 'bind';
      pillText.textContent = activeBackend === 'meta'
        ? t('statusActiveMeta', { count: selCount })
        : t('statusActiveBind', { count: selCount });
    } else {
      pill.dataset.state = 'warn';
      pillText.textContent = t('statusPendingReboot', { count: selCount });
    }
  }

  // Update Sheet Overview Tiles
  const rootTile = $('tileRootValue');
  if (rootTile) {
    const root = s.root || '—';
    const meta = s.metaId ? ` · ${s.metaId}` : '';
    rootTile.textContent = `${root}${meta}`;
  }

  const mountTile = $('tileMountValue');
  if (mountTile) {
    const mode = (s.runtimeMode || s.effectiveMode || 'bind').toUpperCase();
    const eff = (s.featureEffective && s.uirEffective) ? t('effectiveYes') : t('effectiveNo');
    mountTile.textContent = `${mode} (${eff})`;
  }

  const featTile = $('tileFeatureValue');
  if (featTile) {
    const scheme = s.featureScheme || '—';
    if (scheme === 'hdr_generic_global') featTile.textContent = t('schemeGlobal');
    else if (scheme === 'inactive') featTile.textContent = t('schemeInactive');
    else if (scheme === 'missing_backup') featTile.textContent = t('schemeMissing');
    else if (scheme === 'unsupported') featTile.textContent = t('schemeUnsupported');
    else featTile.textContent = `${scheme} (+${s.featureSelected ?? selCount})`;
  }

  const uirTile = $('tileUirValue');
  if (uirTile) {
    if (s.uirScheme === 'inactive') uirTile.textContent = t('schemeInactive');
    else if (s.uirScheme === 'unsupported') uirTile.textContent = t('schemeUnsupported');
    else uirTile.textContent = `app_list (+${s.uirSelected ?? selCount})`;
  }

  // Sync Mount Mode Radio Cards
  const cfgMode = ['auto', 'meta', 'bind'].includes(s.configuredMode) ? s.configuredMode : 'auto';
  document.querySelectorAll('#mountModeGroup .mode-card').forEach((card) => {
    const isMatch = card.dataset.mode === cfgMode;
    card.classList.toggle('active', isMatch);
    card.setAttribute('aria-checked', String(isMatch));
  });
}

// ---------- Progress Banner ----------
function updateProgressBanner() {
  const banner = $('progressBanner');
  const textEl = $('progressText');
  const pctEl = $('progressPercent');
  const fillEl = $('progressFill');
  if (!banner || !textEl || !pctEl || !fillEl) return;

  if (state.isLoadingPackages) {
    banner.hidden = false;
    textEl.textContent = state.includeSystem ? t('statusLoadingSystem') : t('statusInit');
    pctEl.textContent = '';
    fillEl.classList.add('indeterminate');
    fillEl.style.width = '';
    return;
  }

  if (state.isResolvingLabels && state.apps.length > 0) {
    const total = state.apps.length;
    const done = state.apps.filter((a) => a.labeled).length;
    if (done < total) {
      banner.hidden = false;
      const pct = Math.round((done / total) * 100);
      textEl.textContent = state.cacheWasEmpty
        ? t('statusMatchingFirst', { done, total })
        : t('statusMatchingCheck', { done, total });
      pctEl.textContent = `${pct}%`;
      fillEl.classList.remove('indeterminate');
      fillEl.style.width = `${pct}%`;
      return;
    }
  }

  banner.hidden = true;
}

// ---------- Keyed Card Creation & Updates (Zero Flicker!) ----------
function renderCardBadges(app, badgesEl) {
  if (!badgesEl) return;
  badgesEl.textContent = '';

  const addTag = (label, cls) => {
    const span = document.createElement('span');
    span.className = `app-tag ${cls}`;
    span.textContent = label;
    badgesEl.appendChild(span);
  };

  if (app.uninstalled) addTag(t('tagUninstalled'), 'tag-uninstalled');
  if (app.isSystem) addTag(t('tagSystem'), 'tag-system');
  if (app.stockHdr) addTag(t('tagStockHdr'), 'tag-stock');
  if (app.stockUir) addTag(t('tagStockUir'), 'tag-stock');
}

function getOrCreateCardNode(app) {
  let node = state.cardNodes.get(app.pkg);
  if (!node) {
    const tpl = $('cardTemplate');
    node = tpl.content.firstElementChild.cloneNode(true);
    node.dataset.pkg = app.pkg;

    const iconContainer = node.querySelector('.app-icon-container');
    const loaderEl = node.querySelector('.loader');
    const iconEl = node.querySelector('.app-icon');
    const pkgEl = node.querySelector('.package-name');

    if (iconContainer) iconContainer.dataset.uninstalled = app.uninstalled ? '1' : '0';
    if (loaderEl) loaderEl.setAttribute('data-package', app.pkg);
    if (iconEl) iconEl.setAttribute('data-package', app.pkg);
    if (pkgEl) pkgEl.textContent = app.pkg;

    state.cardNodes.set(app.pkg, node);
  }

  const nameEl = node.querySelector('.app-name');
  if (nameEl && nameEl.textContent !== app.name) {
    nameEl.textContent = app.name;
  }

  const badgesEl = node.querySelector('.app-badges');
  renderCardBadges(app, badgesEl);

  const isSel = state.selected.has(app.pkg);
  node.classList.toggle('is-selected', isSel);
  const cb = node.querySelector('.checkbox');
  if (cb && cb.checked !== isSel) {
    cb.checked = isSel;
  }

  return node;
}

function syncCardSelectionState(pkg) {
  const node = state.cardNodes.get(pkg);
  if (!node) return;
  const isSel = state.selected.has(pkg);
  node.classList.toggle('is-selected', isSel);
  const cb = node.querySelector('.checkbox');
  if (cb) cb.checked = isSel;
}

function refreshChipCounts() {
  const allCount = state.apps.length;
  const selCount = state.selected.size;
  const stockCount = state.apps.filter((a) => a.stockHdr || a.stockUir).length;

  const elAll = $('countAll');
  const elSel = $('countSelected');
  const elStock = $('countStock');
  if (elAll) elAll.textContent = String(allCount);
  if (elSel) elSel.textContent = String(selCount);
  if (elStock) elStock.textContent = String(stockCount);
}

function getFilteredAndSortedApps() {
  const q = state.searchQuery.trim().toLowerCase();

  let list = state.apps.filter((app) => {
    if (state.activeTab === 'selected' && !state.selected.has(app.pkg)) return false;
    if (state.activeTab === 'stock' && !(app.stockHdr || app.stockUir)) return false;
    if (q) {
      return app.pkg.toLowerCase().includes(q) || (app.name || '').toLowerCase().includes(q);
    }
    return true;
  });

  // Use a stable sort snapshot while toggling individual checkboxes so cards
  // do not jump away under the user's finger mid-tap!
  const pinnedSet = state.pinnedOrder;
  list.sort((a, b) => {
    if (state.sortSelectedFirst) {
      const aTop = pinnedSet ? pinnedSet.has(a.pkg) : state.selected.has(a.pkg);
      const bTop = pinnedSet ? pinnedSet.has(b.pkg) : state.selected.has(b.pkg);
      if (aTop !== bTop) return aTop ? -1 : 1;
    }
    return (a.name || a.pkg).localeCompare(b.name || b.pkg, undefined, { sensitivity: 'base' });
  });

  return list;
}

function renderAppList({ reanchorSort = false } = {}) {
  if (reanchorSort || !state.pinnedOrder) {
    state.pinnedOrder = new Set(state.selected);
  }

  refreshChipCounts();
  renderStatusUI();

  const listEl = $('list');
  const emptyEl = $('emptyState');
  const emptyDescEl = $('emptyDesc');
  if (!listEl || !emptyEl) return;

  const visibleApps = getFilteredAndSortedApps();

  if (visibleApps.length === 0) {
    listEl.replaceChildren();
    emptyEl.hidden = false;
    if (emptyDescEl) {
      if (state.searchQuery.trim()) emptyDescEl.textContent = t('emptyDescSearch');
      else if (state.activeTab === 'selected') emptyDescEl.textContent = t('emptyDescSelected');
      else if (state.activeTab === 'stock') emptyDescEl.textContent = t('emptyDescStock');
      else emptyDescEl.textContent = t('emptyDescSearch');
    }
    return;
  }

  emptyEl.hidden = true;
  const desiredNodes = visibleApps.map((app) => getOrCreateCardNode(app));

  // Minimal DOM reconciliation: only touch DOM order if nodes actually changed
  let identical = listEl.children.length === desiredNodes.length;
  if (identical) {
    for (let i = 0; i < desiredNodes.length; i++) {
      if (listEl.children[i] !== desiredNodes[i]) {
        identical = false;
        break;
      }
    }
  }

  if (!identical) {
    const frag = document.createDocumentFragment();
    for (const node of desiredNodes) frag.appendChild(node);
    listEl.replaceChildren(frag);
  }

  iconLoader.setupIconIntersectionObserver();
}

// ---------- Persistence Helpers ----------
function persistSelectionRealtime({ showFeedback = false } = {}) {
  const pkgs = Array.from(state.selected);
  refreshChipCounts();
  renderStatusUI();

  queueSelectionWrite(pkgs)
    .then(() => {
      scheduleXmlRebuild((nextStatus) => {
        state.status = nextStatus;
        renderStatusUI();
      });
      if (showFeedback) {
        showSnackbar(t('toastSavedRealtime', { count: pkgs.length }));
      }
    })
    .catch((err) => {
      logger.error('save', 'Realtime save failed', { error: String(err) });
      showSnackbar(t('toastOpFailed'), { nativeAlso: true });
    });
}

// ---------- Package Loading & Label Resolution ----------
async function reloadPackageList() {
  const token = ++state.pipelineToken;
  state.isLoadingPackages = true;
  updateProgressBanner();

  try {
    const entries = await discoverPackages({
      selectedSet: state.selected,
      includeSystem: state.includeSystem
    });

    if (token !== state.pipelineToken) return;

    state.apps = entries.map(({ pkg, isSystem, uninstalled }) => {
      const cached = state.cache.get(pkg);
      const baseName = cached?.name || fallbackAppName(pkg);
      return {
        pkg,
        name: baseName,
        labeled: Boolean(cached?.name) || uninstalled,
        failed: Boolean(uninstalled),
        isSystem: Boolean(isSystem),
        uninstalled: Boolean(uninstalled),
        stockHdr: state.stockFeature.has(pkg),
        stockUir: state.stockUir.has(pkg)
      };
    });

    state.appMap.clear();
    state.apps.forEach((app) => state.appMap.set(app.pkg, app));

    state.isLoadingPackages = false;
    state.isResolvingLabels = state.apps.some((a) => !a.labeled);
    updateProgressBanner();
    renderAppList({ reanchorSort: true });

    if (state.isResolvingLabels) {
      let resolvedSinceFlush = 0;
      await runLabelPipeline(state.apps, {
        isCancelled: () => token !== state.pipelineToken,
        onResolved: (app, label, isFallback) => {
          app.name = label;
          app.labeled = true;
          app.failed = isFallback;

          if (!isFallback) {
            const prev = state.cache.get(app.pkg);
            if (!prev || prev.name !== label) {
              state.cache.set(app.pkg, { name: label, timestamp: Date.now() });
              state.cacheDirty = true;
              resolvedSinceFlush++;
            }
          }

          // Update card title directly in DOM without re-rendering list
          const node = state.cardNodes.get(app.pkg);
          const nameEl = node?.querySelector('.app-name');
          if (nameEl) nameEl.textContent = label;

          updateProgressBanner();
          if (resolvedSinceFlush >= 25) {
            resolvedSinceFlush = 0;
            saveLabelCache(state.cache);
            state.cacheDirty = false;
          }
        }
      });

      if (token === state.pipelineToken) {
        state.isResolvingLabels = false;
        updateProgressBanner();
        if (state.cacheDirty) {
          await saveLabelCache(state.cache);
          state.cacheDirty = false;
        }
        // Re-sort alphabetically if no search is active and user hasn't scrolled deep
        if ((window.scrollY || 0) < 80) {
          renderAppList({ reanchorSort: false });
        }
      }
    }
  } catch (error) {
    logger.error('packages', 'Failed to load package list', { error: String(error) });
    state.isLoadingPackages = false;
    state.isResolvingLabels = false;
    updateProgressBanner();
  }
}

// ---------- Sheet / Menu / Dialog Visibility Helpers ----------
function setMenuOpen(open) {
  const menu = $('overflowMenu');
  const toggle = $('menuToggleBtn');
  if (!menu || !toggle) return;
  menu.classList.toggle('open', open);
  toggle.setAttribute('aria-expanded', String(open));
}

function setSheetOpen(open) {
  const backdrop = $('sheetBackdrop');
  const sheet = $('controlSheet');
  if (!backdrop || !sheet) return;
  if (open) setMenuOpen(false);
  backdrop.classList.toggle('open', open);
  sheet.classList.toggle('open', open);
  syncBodyScrollLock();
}

function setDialogOpen(overlayId, open) {
  const el = $(overlayId);
  if (!el) return;
  if (open) setMenuOpen(false);
  el.classList.toggle('open', open);
  syncBodyScrollLock();
}

// ---------- Import / Export Helpers ----------
function buildExportJson() {
  const payload = {
    module: 'enable-hdr-oneplus13-webui',
    exportedAt: new Date().toISOString(),
    packages: [...state.selected].sort()
  };
  return JSON.stringify(payload, null, 2);
}

function parseImportText(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map(String).map((s) => s.trim()).filter(isValidPackageName);
    if (parsed && Array.isArray(parsed.packages)) {
      return parsed.packages.map(String).map((s) => s.trim()).filter(isValidPackageName);
    }
  } catch (_) {}

  const found = [];
  for (const line of text.split(/[\r\n,;]+/)) {
    const cleaned = line
      .replace(/.*name="([^"]+)".*/, '$1')
      .replace(/<\/?app>/g, '')
      .trim();
    if (isValidPackageName(cleaned)) found.push(cleaned);
  }
  return [...new Set(found)];
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return ok;
}

// ---------- Event Binding ----------
function bindEvents() {
  // 1. Event Delegation for App List (1 listener for all cards!)
  const listEl = $('list');
  listEl?.addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    const pkg = card.dataset.pkg;
    if (!pkg) return;

    const cb = card.querySelector('.checkbox');
    const clickedInput = e.target === cb;
    const nextChecked = clickedInput ? cb.checked : !state.selected.has(pkg);

    if (nextChecked) state.selected.add(pkg);
    else state.selected.delete(pkg);

    syncCardSelectionState(pkg);
    if (state.activeTab === 'selected' && !nextChecked) {
      renderAppList({ reanchorSort: false });
    }
    persistSelectionRealtime({ showFeedback: true });
  });

  // 2. Search Input & Contextual Clear Button
  const searchInput = $('searchInput');
  const clearBtn = $('clearSearchBtn');
  let searchRaf = 0;

  const syncSearchUI = () => {
    const val = searchInput?.value || '';
    clearBtn?.classList.toggle('visible', val.length > 0);
    state.searchQuery = val;
    if (searchRaf) cancelAnimationFrame(searchRaf);
    searchRaf = requestAnimationFrame(() => {
      renderAppList({ reanchorSort: false });
    });
  };

  searchInput?.addEventListener('input', syncSearchUI);
  clearBtn?.addEventListener('click', () => {
    if (!searchInput) return;
    searchInput.value = '';
    syncSearchUI();
    searchInput.focus();
  });

  // 3. Filter Chips
  document.querySelectorAll('.md-chip[data-tab]').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.activeTab = chip.dataset.tab || 'all';
      document.querySelectorAll('.md-chip[data-tab]').forEach((c) => {
        const active = c === chip;
        c.classList.toggle('selected', active);
        c.setAttribute('aria-pressed', String(active));
      });
      renderAppList({ reanchorSort: true });
    });
  });

  const sysChip = $('chipIncludeSystem');
  sysChip?.addEventListener('click', async () => {
    state.includeSystem = !state.includeSystem;
    sysChip.classList.toggle('selected', state.includeSystem);
    sysChip.setAttribute('aria-pressed', String(state.includeSystem));
    await reloadPackageList();
  });

  const sortChip = $('chipSortSelected');
  sortChip?.addEventListener('click', () => {
    state.sortSelectedFirst = !state.sortSelectedFirst;
    sortChip.classList.toggle('selected', state.sortSelectedFirst);
    sortChip.setAttribute('aria-pressed', String(state.sortSelectedFirst));
    renderAppList({ reanchorSort: true });
  });

  // 4. Overflow Menu & Batch Selection with Undo
  $('menuToggleBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = $('overflowMenu')?.classList.contains('open');
    setMenuOpen(!isOpen);
  });

  document.addEventListener('click', (e) => {
    const menu = $('overflowMenu');
    const toggle = $('menuToggleBtn');
    if (menu?.classList.contains('open') && !menu.contains(e.target) && !toggle?.contains(e.target)) {
      setMenuOpen(false);
    }
  });

  $('menuSelectVisible')?.addEventListener('click', () => {
    setMenuOpen(false);
    const snapshot = new Set(state.selected);
    const visible = getFilteredAndSortedApps().filter((a) => !a.uninstalled);
    let added = 0;
    for (const app of visible) {
      if (!state.selected.has(app.pkg)) {
        state.selected.add(app.pkg);
        syncCardSelectionState(app.pkg);
        added++;
      }
    }
    persistSelectionRealtime();
    showSnackbar(t('toastSelectBatch', { count: added }), {
      actionLabel: t('undo'),
      onAction: () => {
        state.selected = snapshot;
        state.apps.forEach((a) => syncCardSelectionState(a.pkg));
        renderAppList({ reanchorSort: true });
        persistSelectionRealtime();
        showSnackbar(t('toastUndone'));
      }
    });
  });

  $('menuDeselectVisible')?.addEventListener('click', () => {
    setMenuOpen(false);
    const snapshot = new Set(state.selected);
    const visible = getFilteredAndSortedApps();
    let removed = 0;
    for (const app of visible) {
      if (state.selected.has(app.pkg)) {
        state.selected.delete(app.pkg);
        syncCardSelectionState(app.pkg);
        removed++;
      }
    }
    if (state.activeTab === 'selected') renderAppList({ reanchorSort: true });
    persistSelectionRealtime();
    showSnackbar(t('toastDeselectBatch', { count: removed }), {
      actionLabel: t('undo'),
      onAction: () => {
        state.selected = snapshot;
        state.apps.forEach((a) => syncCardSelectionState(a.pkg));
        renderAppList({ reanchorSort: true });
        persistSelectionRealtime();
        showSnackbar(t('toastUndone'));
      }
    });
  });

  $('menuTransfer')?.addEventListener('click', () => {
    setMenuOpen(false);
    const ta = $('transferTextarea');
    if (ta) ta.value = buildExportJson();
    setDialogOpen('transferOverlay', true);
  });

  $('menuReload')?.addEventListener('click', async () => {
    setMenuOpen(false);
    await reloadPackageList();
  });

  $('menuFullscreen')?.addEventListener('click', async () => {
    setMenuOpen(false);
    const docEl = document.documentElement;
    const active = document.fullscreenElement || document.webkitFullscreenElement;
    try {
      if (active) {
        await (document.exitFullscreen?.() || document.webkitExitFullscreen?.());
      } else if (docEl.requestFullscreen || docEl.webkitRequestFullscreen) {
        await (docEl.requestFullscreen?.() || docEl.webkitRequestFullscreen?.());
      } else {
        showSnackbar(t('toastFullscreenUnsupported'));
      }
    } catch (_) {
      showSnackbar(t('toastFullscreenUnsupported'));
    }
  });

  const syncFullscreenLabel = () => {
    const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    const el = $('menuFullscreenText');
    if (el) el.textContent = active ? t('menuExitFullscreen') : t('menuFullscreen');
  };
  document.addEventListener('fullscreenchange', syncFullscreenLabel);
  document.addEventListener('webkitfullscreenchange', syncFullscreenLabel);

  // 5. Control Center Bottom Sheet
  $('openSheetBtn')?.addEventListener('click', () => setSheetOpen(true));
  $('statusPill')?.addEventListener('click', () => setSheetOpen(true));
  $('closeSheetBtn')?.addEventListener('click', () => setSheetOpen(false));
  $('sheetBackdrop')?.addEventListener('click', () => setSheetOpen(false));

  // Mount Strategy Cards
  document.querySelectorAll('#mountModeGroup .mode-card').forEach((card) => {
    card.addEventListener('click', async () => {
      const mode = card.dataset.mode || 'auto';
      try {
        state.status = await setMountMode(mode);
        renderStatusUI();
        showSnackbar(t('toastMountSaved'), { nativeAlso: true });
      } catch (err) {
        logger.error('mount', 'setMountMode failed', { error: String(err) });
        showSnackbar(t('toastOpFailed'), { nativeAlso: true });
      }
    });
  });

  // Theme, Palette & Language Controls
  document.querySelectorAll('[data-theme-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const currentPalette = document.documentElement.getAttribute('data-palette') || 'indigo';
      applyThemeAndPalette(btn.dataset.themeOpt, currentPalette);
    });
  });

  document.querySelectorAll('[data-palette-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const currentTheme = document.documentElement.getAttribute('data-theme') || 'auto';
      applyThemeAndPalette(currentTheme, btn.dataset.paletteOpt);
    });
  });

  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => {
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'auto';
    const currentPalette = document.documentElement.getAttribute('data-palette') || 'indigo';
    if (currentTheme === 'auto') applyThemeAndPalette('auto', currentPalette);
  });

  document.querySelectorAll('[data-lang-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.langOpt || 'auto';
      setLang(next);
      document.querySelectorAll('[data-lang-opt]').forEach((b) => {
        b.classList.toggle('active', b.dataset.langOpt === getLangSetting());
      });
      // Re-localize dynamic card badges, status pill & fullscreen item
      state.apps.forEach((app) => {
        const node = state.cardNodes.get(app.pkg);
        if (node) renderCardBadges(app, node.querySelector('.app-badges'));
      });
      syncFullscreenLabel();
      updateProgressBanner();
      renderAppList({ reanchorSort: false });
    });
  });

  // Quick Apply & Maintenance Buttons
  const handleApplyNow = async () => {
    try {
      state.status = await applyNow(Array.from(state.selected));
      renderStatusUI();
      showSnackbar(t('toastApplySuccess'), { nativeAlso: true });
    } catch (err) {
      logger.error('mount', 'applyNow failed', { error: String(err) });
      showSnackbar(t('toastOpFailed'), { nativeAlso: true });
    }
  };

  $('quickApplyBtn')?.addEventListener('click', handleApplyNow);
  $('sheetApplyBtn')?.addEventListener('click', async () => {
    await handleApplyNow();
    setSheetOpen(false);
  });

  $('sheetRebuildBtn')?.addEventListener('click', async () => {
    try {
      await queueSelectionWrite(Array.from(state.selected));
      state.status = await rebuildXmlNow();
      renderStatusUI();
      showSnackbar(t('toastRebuildSuccess'), { nativeAlso: true });
    } catch (err) {
      logger.error('rebuild', 'Manual rebuild failed', { error: String(err) });
      showSnackbar(t('toastOpFailed'), { nativeAlso: true });
    }
  });

  $('sheetRefreshSourceBtn')?.addEventListener('click', async () => {
    const ok = await askConfirm({
      title: t('refreshSourceTitle'),
      body: t('refreshSourceBody'),
      okLabel: t('refreshSourceAction')
    });
    if (!ok) return;
    try {
      state.status = await scheduleSourceRefresh();
      renderStatusUI();
      showSnackbar(t('toastRefreshScheduled'), { nativeAlso: true });
    } catch (err) {
      showSnackbar(t('toastOpFailed'), { nativeAlso: true });
    }
  });

  // Diagnostics Dialog
  const loadDiagnostics = async () => {
    const out = $('diagOutput');
    if (out) out.textContent = '…';
    setDialogOpen('diagOverlay', true);
    const text = await fetchDiagnosticsReport();
    if (out) out.textContent = text;
  };

  $('sheetDiagBtn')?.addEventListener('click', () => {
    setSheetOpen(false);
    loadDiagnostics();
  });
  $('refreshDiagBtn')?.addEventListener('click', loadDiagnostics);
  $('closeDiagBtn')?.addEventListener('click', () => setDialogOpen('diagOverlay', false));
  $('diagOverlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'diagOverlay') setDialogOpen('diagOverlay', false);
  });
  $('copyDiagBtn')?.addEventListener('click', async () => {
    const text = $('diagOutput')?.textContent || '';
    if (await copyToClipboard(text)) showSnackbar(t('copiedToast'));
  });

  // Transfer (Import / Export) Dialog
  $('closeTransferBtn')?.addEventListener('click', () => setDialogOpen('transferOverlay', false));
  $('transferOverlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'transferOverlay') setDialogOpen('transferOverlay', false);
  });
  $('copyListBtn')?.addEventListener('click', async () => {
    const text = $('transferTextarea')?.value || '';
    if (await copyToClipboard(text)) showSnackbar(t('copiedToast'));
  });
  $('exportDownloadBtn')?.addEventListener('click', async () => {
    try {
      const json = buildExportJson();
      const path = await exportListToDownload(json);
      showSnackbar(t('exportSavedToast', { path }), { nativeAlso: true });
    } catch (err) {
      showSnackbar(t('toastOpFailed'), { nativeAlso: true });
    }
  });
  $('importApplyBtn')?.addEventListener('click', async () => {
    const pkgs = parseImportText($('transferTextarea')?.value || '');
    if (pkgs.length === 0) {
      showSnackbar(t('importEmptyToast'));
      return;
    }
    const prevSnapshot = new Set(state.selected);
    state.selected = new Set(pkgs);
    setDialogOpen('transferOverlay', false);
    await reloadPackageList();
    persistSelectionRealtime();
    showSnackbar(t('importSuccessToast', { count: pkgs.length }), {
      actionLabel: t('undo'),
      onAction: async () => {
        state.selected = prevSnapshot;
        await reloadPackageList();
        persistSelectionRealtime();
        showSnackbar(t('toastUndone'));
      }
    });
  });

  // Reboot Button
  $('sheetRebootBtn')?.addEventListener('click', async () => {
    const ok = await askConfirm({
      title: t('rebootTitle'),
      body: t('rebootBody'),
      okLabel: t('rebootAction'),
      danger: true
    });
    if (!ok) return;
    try {
      await rebootDevice(Array.from(state.selected));
    } catch (err) {
      showSnackbar(t('toastOpFailed'), { nativeAlso: true });
    }
  });

  // Confirm Dialog Buttons
  $('confirmCancelBtn')?.addEventListener('click', () => closeConfirm(false));
  $('confirmOkBtn')?.addEventListener('click', () => closeConfirm(true));
  $('confirmOverlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'confirmOverlay') closeConfirm(false);
  });

  // Snackbar Action
  $('snackbarAction')?.addEventListener('click', () => {
    const fn = snackbarActionHandler;
    snackbarActionHandler = null;
    $('snackbar')?.classList.remove('visible');
    if (fn) fn();
  });

  // Global Escape Shortcut
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if ($('confirmOverlay')?.classList.contains('open')) return closeConfirm(false);
    if ($('diagOverlay')?.classList.contains('open')) return setDialogOpen('diagOverlay', false);
    if ($('transferOverlay')?.classList.contains('open')) return setDialogOpen('transferOverlay', false);
    if ($('controlSheet')?.classList.contains('open')) return setSheetOpen(false);
    if ($('overflowMenu')?.classList.contains('open')) return setMenuOpen(false);
    if (searchInput && searchInput.value) {
      searchInput.value = '';
      syncSearchUI();
    }
  });
}

// ---------- Startup Sequence ----------
async function bootstrapApp() {
  initI18n();
  applyI18n();

  // Sync saved theme, palette & language UI controls
  const savedTheme = document.documentElement.getAttribute('data-theme') || 'auto';
  const savedPalette = document.documentElement.getAttribute('data-palette') || 'indigo';
  applyThemeAndPalette(savedTheme, savedPalette);

  document.querySelectorAll('[data-lang-opt]').forEach((b) => {
    b.classList.toggle('active', b.dataset.langOpt === getLangSetting());
  });

  bindEvents();
  await clearLogOnStartup();

  updateProgressBanner();
  const boot = await bootstrapBackend();
  state.isDemo = boot.isDemo;
  state.status = boot.status;
  state.selected = boot.selected;
  state.stockFeature = boot.stockFeature;
  state.stockUir = boot.stockUir;
  state.cache = boot.cache;
  state.cacheWasEmpty = boot.cacheWasEmpty;

  const demoBadge = $('demoBadge');
  if (demoBadge) demoBadge.hidden = !state.isDemo;

  renderStatusUI();
  probeMonetSupport();
  await reloadPackageList();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapApp);
} else {
  bootstrapApp();
}
