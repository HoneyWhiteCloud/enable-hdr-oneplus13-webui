// ============================================================================
// Material Design 3 WebUI — Internationalization (zh-Hans / zh-Hant / en)
// ============================================================================

const LS_LANG_KEY = 'hdr_webui_lang';
let currentLang = 'auto';

const DICT = {
  'zh-Hans': {
    title: 'HDR 应用管理',
    demoMode: '预览模式',
    searchPlaceholder: '搜索应用名称或包名…',
    clearSearch: '清除搜索',
    applyNowShort: '立即套用',
    openSettings: '模块设置与工具',
    openMenu: '更多操作',

    // Filter chips
    filterAll: '全部',
    filterSelected: '已启用',
    filterStock: '系统内置',
    filterIncludeSystem: '显示系统应用',
    sortSelectedFirst: '已选置顶',

    // Status pill
    statusActiveBind: ({ count }) => `Bind 已生效 · ${count} 项`,
    statusActiveMeta: ({ count }) => `元模块已生效 · ${count} 项`,
    statusGlobalHdr: '全局 HDR 原生开启',
    statusIdle: '未启用白名单覆盖',
    statusPendingReboot: ({ count }) => `待生效 · 已选 ${count} 项`,
    statusError: '状态读取异常',

    // Progress banner
    statusInit: '正在读取模块配置与应用列表…',
    statusMatchingFirst: ({ done, total }) => `首次建立应用名称缓存… (${done}/${total})`,
    statusMatchingCheck: ({ done, total }) => `正在同步应用名称… (${done}/${total})`,
    statusLoadingSystem: '正在加载系统应用列表…',

    // App card tags
    tagStockHdr: '内置 HDR',
    tagStockUir: '内置 UIR',
    tagSystem: '系统应用',
    tagUninstalled: '未安装',

    // Empty state
    emptyTitle: '未找到匹配的应用',
    emptyDescSearch: '请尝试更换关键词，或开启「显示系统应用」查找预装软件。',
    emptyDescSelected: '当前尚未勾选任何应用，可在「全部」列表中点选启用。',
    emptyDescStock: '未在当前系统备份中检测到内置白名单应用。',

    // Overflow menu
    menuSelectVisible: '全选当前列表',
    menuDeselectVisible: '清空当前列表',
    menuTransfer: '导入 / 导出配置',
    menuReload: '重新加载列表',
    menuFullscreen: '全屏显示',
    menuExitFullscreen: '退出全屏',

    // Control Center Bottom Sheet
    sheetTitle: '控制中心与设置',
    close: '关闭',
    secOverview: '运行状态概览',
    tileRootEnv: 'Root 与元模块',
    tileMountState: '当前生效模式',
    tileFeatureXml: 'HDR 特性方案',
    tileUirXml: 'UIR 提亮白名单',
    schemeGlobal: '全局原生 HDR',
    schemeInactive: '未激活 (0 项)',
    schemeMissing: '缺少系统备份',
    schemeUnsupported: '未知 XML 结构',
    effectiveYes: '已生效',
    effectiveNo: '待重启',

    secMountMode: '挂载策略',
    modeAutoTitle: '自动选择（推荐）',
    modeAutoDesc: '仅在检测到支持 my_product 分区的 Hybrid / Magic 元模块时托管，否则自动回退精准 Bind 挂载。',
    modeMetaTitle: '元模块优先',
    modeMetaDesc: '将生成的 XML 放入模块树交由元模块挂载；post-mount 阶段校验失败时仍会用 Bind 兜底。',
    modeBindTitle: '强制 Bind 挂载',
    modeBindDesc: '直接在 init 命名空间精准挂载两个配置文件，兼容官方 meta-overlayfs、Mountify 与无元模块环境。',

    secAppearance: '外观与语言',
    themeAuto: '跟随系统',
    themeLight: '浅色',
    themeDark: '深色',
    paletteIndigo: '靛蓝',
    paletteEmerald: '翡翠',
    paletteAmber: '琥珀',
    paletteRose: '樱粉',
    paletteMonet: '动态取色',
    langAuto: '自动',
    langZhHans: '简体',
    langZhHant: '繁體',
    langEn: 'EN',

    secMaintenance: '维护与诊断',
    btnApplyNow: '立即套用配置',
    btnRebuildXml: '重新生成 XML',
    btnRefreshSource: '下次开机重抓原档',
    btnDiagnostics: '挂载诊断与日志',
    btnReboot: '保存并重启设备',

    // Diagnostics Dialog
    diagTitle: '挂载诊断与运行日志',
    copyText: '复制内容',
    copiedToast: '已复制到剪贴板',
    refreshDiag: '刷新',

    // Import / Export Dialog
    transferTitle: '导入 / 导出应用列表',
    transferDesc: '每行一个包名，或粘贴 JSON 配置。导出文件可保存至 Download 目录方便刷机后恢复。',
    btnExportDownload: '导出到 Download',
    btnCopyList: '复制列表',
    btnImportApply: '导入并覆盖',
    exportSavedToast: ({ path }) => `已导出至 ${path}`,
    importSuccessToast: ({ count }) => `已导入 ${count} 个应用，重启后完整生效`,
    importEmptyToast: '未识别到有效的 Android 包名',

    // Confirm Dialogs
    confirmCancel: '取消',
    confirmOk: '确定',
    rebootTitle: '确认重启设备？',
    rebootBody: '将在写入最新 HDR 白名单并重新生成 XML 后立即重启手机。',
    rebootAction: '立即重启',
    refreshSourceTitle: '重新抓取系统原档？',
    refreshSourceBody: '将在下次开机挂载前丢弃旧备份，从干净的 ColorOS 系统分区重新提取原始 XML 并合成您的列表（适合 OTA 系统更新后使用）。',
    refreshSourceAction: '安排重抓',

    // Snackbars / Toasts
    undo: '撤销',
    rebootShort: '重启',
    toastSavedRealtime: ({ count }) => `已自动保存（共 ${count} 项），重启或点「立即套用」生效`,
    toastSelectBatch: ({ count }) => `已勾选 ${count} 个应用`,
    toastDeselectBatch: ({ count }) => `已取消勾选 ${count} 个应用`,
    toastUndone: '已撤销更改',
    toastMountSaved: '挂载策略已保存，下次开机完整生效',
    toastApplySuccess: '已套用至全局命名空间；部分显示服务仍建议重启生效',
    toastRebuildSuccess: 'XML 配置文件已重新生成',
    toastRefreshScheduled: '已安排在下次开机时重新抓取系统原档',
    toastOpFailed: '操作失败，请打开「挂载诊断」查看原因',
    toastFullscreenUnsupported: '当前 WebView 环境不支持全屏切换',
  },

  'zh-Hant': {
    title: 'HDR 應用管理',
    demoMode: '預覽模式',
    searchPlaceholder: '搜尋應用名稱或套件名…',
    clearSearch: '清除搜尋',
    applyNowShort: '立即套用',
    openSettings: '模組設定與工具',
    openMenu: '更多操作',

    filterAll: '全部',
    filterSelected: '已啟用',
    filterStock: '系統內建',
    filterIncludeSystem: '顯示系統應用',
    sortSelectedFirst: '已選置頂',

    statusActiveBind: ({ count }) => `Bind 已生效 · ${count} 項`,
    statusActiveMeta: ({ count }) => `元模組已生效 · ${count} 項`,
    statusGlobalHdr: '全域 HDR 原生開啟',
    statusIdle: '未啟用白名單覆寫',
    statusPendingReboot: ({ count }) => `待生效 · 已選 ${count} 項`,
    statusError: '狀態讀取異常',

    statusInit: '正在讀取模組設定與應用清單…',
    statusMatchingFirst: ({ done, total }) => `首次建立應用名稱快取… (${done}/${total})`,
    statusMatchingCheck: ({ done, total }) => `正在同步應用名稱… (${done}/${total})`,
    statusLoadingSystem: '正在載入系統應用清單…',

    tagStockHdr: '內建 HDR',
    tagStockUir: '內建 UIR',
    tagSystem: '系統應用',
    tagUninstalled: '未安裝',

    emptyTitle: '找不到符合的應用',
    emptyDescSearch: '請嘗試更換關鍵字，或開啟「顯示系統應用」尋找預載軟體。',
    emptyDescSelected: '目前尚未勾選任何應用，可在「全部」清單中點選啟用。',
    emptyDescStock: '未在目前系統備份中偵測到內建白名單應用。',

    menuSelectVisible: '全選目前清單',
    menuDeselectVisible: '清空目前清單',
    menuTransfer: '匯入／匯出設定',
    menuReload: '重新載入清單',
    menuFullscreen: '全螢幕顯示',
    menuExitFullscreen: '退出全螢幕',

    sheetTitle: '控制中心與設定',
    close: '關閉',
    secOverview: '執行狀態概覽',
    tileRootEnv: 'Root 與元模組',
    tileMountState: '目前生效模式',
    tileFeatureXml: 'HDR 特性方案',
    tileUirXml: 'UIR 提亮白名單',
    schemeGlobal: '全域原生 HDR',
    schemeInactive: '未啟用 (0 項)',
    schemeMissing: '缺少系統備份',
    schemeUnsupported: '未知 XML 結構',
    effectiveYes: '已生效',
    effectiveNo: '待重開機',

    secMountMode: '掛載策略',
    modeAutoTitle: '自動選擇（推薦）',
    modeAutoDesc: '僅在偵測到支援 my_product 分區的 Hybrid／Magic 元模組時託管，否則自動回退精準 Bind 掛載。',
    modeMetaTitle: '元模組優先',
    modeMetaDesc: '將生成的 XML 放入模組樹交由元模組掛載；post-mount 階段驗證失敗時仍會以 Bind 兜底。',
    modeBindTitle: '強制 Bind 掛載',
    modeBindDesc: '直接在 init 命名空間精準掛載兩個設定檔，相容官方 meta-overlayfs、Mountify 與無元模組環境。',

    secAppearance: '外觀與語言',
    themeAuto: '跟隨系統',
    themeLight: '淺色',
    themeDark: '深色',
    paletteIndigo: '靛藍',
    paletteEmerald: '翡翠',
    paletteAmber: '琥珀',
    paletteRose: '櫻粉',
    paletteMonet: '動態取色',
    langAuto: '自動',
    langZhHans: '簡體',
    langZhHant: '繁體',
    langEn: 'EN',

    secMaintenance: '維護與診斷',
    btnApplyNow: '立即套用設定',
    btnRebuildXml: '重新生成 XML',
    btnRefreshSource: '下次開機重抓原檔',
    btnDiagnostics: '掛載診斷與日誌',
    btnReboot: '儲存並重新開機',

    diagTitle: '掛載診斷與執行日誌',
    copyText: '複製內容',
    copiedToast: '已複製到剪貼簿',
    refreshDiag: '重新整理',

    transferTitle: '匯入／匯出應用清單',
    transferDesc: '每行一個套件名，或貼上 JSON 設定。匯出檔案可儲存至 Download 目錄方便刷機後還原。',
    btnExportDownload: '匯出至 Download',
    btnCopyList: '複製清單',
    btnImportApply: '匯入並覆蓋',
    exportSavedToast: ({ path }) => `已匯出至 ${path}`,
    importSuccessToast: ({ count }) => `已匯入 ${count} 個應用，重新開機後完整套用`,
    importEmptyToast: '未識別到有效的 Android 套件名',

    confirmCancel: '取消',
    confirmOk: '確定',
    rebootTitle: '確定要重新開機？',
    rebootBody: '將在寫入最新 HDR 白名單並重新生成 XML 後立即重新啟動裝置。',
    rebootAction: '立即重新開機',
    refreshSourceTitle: '重新擷取系統原檔？',
    refreshSourceBody: '將在下次開機掛載前捨棄舊備份，從乾淨的 ColorOS 系統分區重新擷取原始 XML 並合成清單（適合 OTA 更新後使用）。',
    refreshSourceAction: '排程重抓',

    undo: '復原',
    rebootShort: '重開機',
    toastSavedRealtime: ({ count }) => `已自動儲存（共 ${count} 項），重開機或點「立即套用」生效`,
    toastSelectBatch: ({ count }) => `已勾選 ${count} 個應用`,
    toastDeselectBatch: ({ count }) => `已取消勾選 ${count} 個應用`,
    toastUndone: '已復原變更',
    toastMountSaved: '掛載策略已儲存，下次開機完整套用',
    toastApplySuccess: '已套用至全域命名空間；部分顯示服務仍建議重新開機套用',
    toastRebuildSuccess: 'XML 設定檔已重新生成',
    toastRefreshScheduled: '已排程於下次開機重新擷取系統原檔',
    toastOpFailed: '操作失敗，請開啟「掛載診斷」查看原因',
    toastFullscreenUnsupported: '目前 WebView 環境不支援全螢幕切換',
  },

  'en': {
    title: 'HDR App Manager',
    demoMode: 'Preview',
    searchPlaceholder: 'Search app name or package…',
    clearSearch: 'Clear search',
    applyNowShort: 'Apply',
    openSettings: 'Settings & tools',
    openMenu: 'More actions',

    filterAll: 'All',
    filterSelected: 'Enabled',
    filterStock: 'OEM Stock',
    filterIncludeSystem: 'System apps',
    sortSelectedFirst: 'Enabled first',

    statusActiveBind: ({ count }) => `Bind active · ${count}`,
    statusActiveMeta: ({ count }) => `Metamodule active · ${count}`,
    statusGlobalHdr: 'Native Global HDR',
    statusIdle: 'No active override',
    statusPendingReboot: ({ count }) => `Pending · ${count} selected`,
    statusError: 'Status unavailable',

    statusInit: 'Loading module state and installed packages…',
    statusMatchingFirst: ({ done, total }) => `Building app label cache… (${done}/${total})`,
    statusMatchingCheck: ({ done, total }) => `Syncing app labels… (${done}/${total})`,
    statusLoadingSystem: 'Loading system packages…',

    tagStockHdr: 'Stock HDR',
    tagStockUir: 'Stock UIR',
    tagSystem: 'System',
    tagUninstalled: 'Uninstalled',

    emptyTitle: 'No matching apps',
    emptyDescSearch: 'Try a different keyword or enable "System apps" to include preinstalled packages.',
    emptyDescSelected: 'No apps are enabled yet. Switch to "All" to pick apps for HDR & UIR.',
    emptyDescStock: 'No stock allowlist packages found in the current OEM backup.',

    menuSelectVisible: 'Select visible apps',
    menuDeselectVisible: 'Clear visible apps',
    menuTransfer: 'Import / Export list',
    menuReload: 'Reload packages',
    menuFullscreen: 'Fullscreen',
    menuExitFullscreen: 'Exit fullscreen',

    sheetTitle: 'Control Center & Settings',
    close: 'Close',
    secOverview: 'Runtime Overview',
    tileRootEnv: 'Root & Metamodule',
    tileMountState: 'Active Backend',
    tileFeatureXml: 'Feature XML Scheme',
    tileUirXml: 'UIR Allowlist',
    schemeGlobal: 'Native Global HDR',
    schemeInactive: 'Inactive (0)',
    schemeMissing: 'Backup missing',
    schemeUnsupported: 'Unsupported XML',
    effectiveYes: 'Effective',
    effectiveNo: 'Needs reboot',

    secMountMode: 'Mount Strategy',
    modeAutoTitle: 'Auto (Recommended)',
    modeAutoDesc: 'Uses custom-partition Hybrid/Magic metamodules when detected; falls back to verified file bind mounts.',
    modeMetaTitle: 'Prefer Metamodule',
    modeMetaDesc: 'Stages XML files under my_product/vendor/etc; post-mount verification still falls back to bind if needed.',
    modeBindTitle: 'Force Bind Mount',
    modeBindDesc: 'Directly bind-mounts both XML files in init mount namespace. Best for official meta-overlayfs or Mountify.',

    secAppearance: 'Appearance & Language',
    themeAuto: 'System',
    themeLight: 'Light',
    themeDark: 'Dark',
    paletteIndigo: 'Indigo',
    paletteEmerald: 'Emerald',
    paletteAmber: 'Amber',
    paletteRose: 'Rose',
    paletteMonet: 'Dynamic',
    langAuto: 'Auto',
    langZhHans: '简体',
    langZhHant: '繁體',
    langEn: 'EN',

    secMaintenance: 'Maintenance & Diagnostics',
    btnApplyNow: 'Apply Immediately',
    btnRebuildXml: 'Rebuild XML Files',
    btnRefreshSource: 'Recapture OEM XML Next Boot',
    btnDiagnostics: 'Mount Diagnostics & Logs',
    btnReboot: 'Save & Reboot Device',

    diagTitle: 'Diagnostics & Logs',
    copyText: 'Copy',
    copiedToast: 'Copied to clipboard',
    refreshDiag: 'Refresh',

    transferTitle: 'Import / Export App List',
    transferDesc: 'Enter one package name per line or paste JSON exported from this module.',
    btnExportDownload: 'Save to Download',
    btnCopyList: 'Copy List',
    btnImportApply: 'Import & Replace',
    exportSavedToast: ({ path }) => `Exported to ${path}`,
    importSuccessToast: ({ count }) => `Imported ${count} apps; reboot to apply fully`,
    importEmptyToast: 'No valid Android package names found',

    confirmCancel: 'Cancel',
    confirmOk: 'Confirm',
    rebootTitle: 'Reboot device now?',
    rebootBody: 'Your latest HDR allowlist will be written and rebuilt before rebooting the device.',
    rebootAction: 'Reboot',
    refreshSourceTitle: 'Recapture OEM originals?',
    refreshSourceBody: 'On the next boot before mounting, existing backups will be discarded and clean ColorOS XML files will be captured again (recommended after an OTA update).',
    refreshSourceAction: 'Schedule',

    undo: 'Undo',
    rebootShort: 'Reboot',
    toastSavedRealtime: ({ count }) => `Saved (${count} enabled). Reboot or tap Apply to activate.`,
    toastSelectBatch: ({ count }) => `Selected ${count} apps`,
    toastDeselectBatch: ({ count }) => `Cleared ${count} apps`,
    toastUndone: 'Changes undone',
    toastMountSaved: 'Mount mode saved for next boot',
    toastApplySuccess: 'Applied to global namespace; reboot recommended for display services',
    toastRebuildSuccess: 'XML configurations rebuilt',
    toastRefreshScheduled: 'OEM XML recapture scheduled for next boot',
    toastOpFailed: 'Operation failed; check Mount Diagnostics',
    toastFullscreenUnsupported: 'Fullscreen is not supported in this WebView',
  }
};

export function resolveSystemLocale() {
  const nav = (navigator.languages && navigator.languages[0]) || navigator.language || '';
  const low = String(nav).toLowerCase();
  if (low.startsWith('zh')) {
    if (low.includes('hant') || low.includes('tw') || low.includes('hk') || low.includes('mo')) {
      return 'zh-Hant';
    }
    return 'zh-Hans';
  }
  return 'en';
}

export function getLangSetting() {
  return currentLang;
}

export function getEffectiveLang() {
  return currentLang === 'auto' ? resolveSystemLocale() : (DICT[currentLang] ? currentLang : 'en');
}

export function initI18n() {
  try {
    const saved = localStorage.getItem(LS_LANG_KEY);
    if (saved && (saved === 'auto' || DICT[saved])) {
      currentLang = saved;
    }
  } catch (_) {}
  document.documentElement.lang = getEffectiveLang();
}

export function setLang(nextLang) {
  currentLang = (nextLang === 'auto' || DICT[nextLang]) ? nextLang : 'auto';
  try {
    if (currentLang === 'auto') localStorage.removeItem(LS_LANG_KEY);
    else localStorage.setItem(LS_LANG_KEY, currentLang);
  } catch (_) {}
  document.documentElement.lang = getEffectiveLang();
  applyI18n();
}

export function t(key, vars = {}) {
  const table = DICT[getEffectiveLang()] || DICT['en'];
  const entry = table[key] ?? DICT['en'][key];
  if (typeof entry === 'function') return entry(vars);
  return entry ?? key;
}

export function applyI18n(root = document) {
  const docTitle = document.querySelector('title');
  if (docTitle) docTitle.textContent = `${t('title')} · OnePlus 13`;

  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  });

  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.setAttribute('placeholder', t(key));
  });

  root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria');
    if (key) {
      const label = t(key);
      el.setAttribute('aria-label', label);
      if (el.hasAttribute('title')) el.setAttribute('title', label);
    }
  });
}
