// ============================================================================
// WebUI X App Icon Loader (v438 Direct Stream + wrapInputStream + Base64)
// ============================================================================

import { logger } from './logger-service.js';

export class IconLoader {
  constructor() {
    this.iconCache = new Map();
    this.iconLoadPromises = new Map();
    this.iconFailures = new Set();
    this.iconObserver = null;
    this.iconViewportHandler = null;
    this.iconViewportFramePending = false;
    this.wrapInputStreamPromise = null;
    this.iconDiagnostics = {
      setupLogged: false,
      observerErrorLogged: false,
      bridgeSampleLogged: false,
      successLogged: false,
      failureLogged: false
    };
  }

  getPackageManagerBridge() {
    // WebUI X may expose the injected interface as a global lexical binding
    // without also defining window.$packageManager.
    try {
      if (typeof $packageManager !== 'undefined' && $packageManager) {
        return $packageManager;
      }
    } catch (_) {}
    return (typeof window !== 'undefined' && window.$packageManager) || null;
  }

  queueIconContainer(container) {
    if (!container || container.dataset.iconRequested === '1') return false;
    if (container.dataset.uninstalled === '1') {
      container.dataset.iconRequested = '1';
      const loader = container.querySelector('.loader');
      if (loader) loader.classList.add('stopped');
      return false;
    }

    const iconEl = container.querySelector('.app-icon');
    const packageName = iconEl?.getAttribute('data-package');
    if (!packageName || !iconEl) return false;

    container.dataset.iconRequested = '1';
    this.iconObserver?.unobserve(container);
    this.loadIcons(packageName).catch((error) => {
      logger.warn('icon', 'Unhandled icon load failure', {
        packageName,
        error: String(error)
      });
    });
    return true;
  }

  scanVisibleIconContainers(forceFirstBatch = false) {
    const containers = Array.from(document.querySelectorAll('.app-icon-container'));
    const viewportHeight = window.innerHeight || document.documentElement?.clientHeight || 0;
    let queued = 0;
    containers.forEach((container, index) => {
      if (container.dataset.iconRequested === '1') return;
      const rect = container.getBoundingClientRect();
      const nearViewport = rect.bottom >= -160 && rect.top <= viewportHeight + 160;
      if (nearViewport || (forceFirstBatch && index < 12)) {
        if (this.queueIconContainer(container)) queued += 1;
      }
    });
    return queued;
  }

  scheduleVisibleIconScan() {
    if (this.iconViewportFramePending) return;
    this.iconViewportFramePending = true;
    const run = () => {
      this.iconViewportFramePending = false;
      this.scanVisibleIconContainers(false);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  setupIconIntersectionObserver() {
    if (this.iconObserver) this.iconObserver.disconnect();
    this.iconObserver = null;

    if (this.iconViewportHandler) {
      window.removeEventListener('resize', this.iconViewportHandler);
      document.removeEventListener('scroll', this.iconViewportHandler, true);
    }

    const containers = Array.from(document.querySelectorAll('.app-icon-container'));
    if (!this.iconDiagnostics.setupLogged) {
      this.iconDiagnostics.setupLogged = true;
      const packageManager = this.getPackageManagerBridge();
      logger.info('icon', 'Icon loader setup', {
        containerCount: containers.length,
        observerAvailable: typeof IntersectionObserver === 'function',
        packageManagerAvailable: !!packageManager,
        getApplicationIconAvailable:
          !!packageManager && typeof packageManager.getApplicationIcon === 'function'
      });
    }

    if (typeof IntersectionObserver === 'function') {
      try {
        this.iconObserver = new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) this.queueIconContainer(entry.target);
          });
        }, {
          rootMargin: '160px',
          threshold: 0
        });
        containers.forEach((container) => {
          if (container.dataset.iconRequested !== '1') {
            this.iconObserver.observe(container);
          }
        });
      } catch (error) {
        if (!this.iconDiagnostics.observerErrorLogged) {
          this.iconDiagnostics.observerErrorLogged = true;
          logger.warn('icon', 'IntersectionObserver setup failed; using viewport scan', {
            error: String(error)
          });
        }
        this.iconObserver = null;
      }
    }

    this.iconViewportHandler = () => this.scheduleVisibleIconScan();
    window.addEventListener('resize', this.iconViewportHandler, { passive: true });
    document.addEventListener('scroll', this.iconViewportHandler, {
      passive: true,
      capture: true
    });

    // Always exercise the bridge on render so silent WebView observers never
    // block the initial batch of app icons.
    this.scanVisibleIconContainers(true);
    setTimeout(() => this.scheduleVisibleIconScan(), 350);
    setTimeout(() => this.scheduleVisibleIconScan(), 1200);

    return this.iconObserver;
  }

  async loadIcons(packageName) {
    const imgElement = document.querySelector(`.app-icon[data-package="${packageName}"]`);
    const loader = document.querySelector(`.loader[data-package="${packageName}"]`);

    if (!imgElement) return;

    if (this.iconFailures.has(packageName)) {
      this.handleIconNotFound(imgElement, loader, packageName);
      return;
    }

    if (this.iconLoadPromises.has(packageName)) {
      await this.iconLoadPromises.get(packageName);
      const resolved = this.iconCache.get(packageName);
      if (resolved) await this.applyIconUrl(imgElement, loader, resolved);
      else this.handleIconNotFound(imgElement, loader, packageName);
      return;
    }

    const task = this.loadIconCandidates(packageName, imgElement, loader);
    this.iconLoadPromises.set(packageName, task);
    try {
      await task;
    } finally {
      this.iconLoadPromises.delete(packageName);
    }
  }

  async loadIconCandidates(packageName, imgElement, loader) {
    const cached = this.iconCache.get(packageName);
    if (cached && await this.applyIconUrl(imgElement, loader, cached)) {
      return;
    }
    if (cached) this.iconCache.delete(packageName);

    const packageManager = this.getPackageManagerBridge();
    if (packageManager && typeof packageManager.getApplicationIcon === 'function') {
      try {
        const raw = await Promise.resolve(
          packageManager.getApplicationIcon(packageName, 0, 0)
        );
        const { url, conversion } = await this.convertWebUIXIcon(raw);
        if (!this.iconDiagnostics.bridgeSampleLogged) {
          this.iconDiagnostics.bridgeSampleLogged = true;
          logger.info('icon', 'WebUI X bridge sample', {
            packageName,
            bridgeOnWindow: typeof window !== 'undefined' && packageManager === window.$packageManager,
            rawType: raw === null ? 'null' : typeof raw,
            rawLength: typeof raw === 'string' ? raw.length : null,
            conversion,
            normalized: !!url
          });
        }
        if (url && await this.applyIconUrl(imgElement, loader, url)) {
          this.iconCache.set(packageName, url);
          this.logIconSuccess(packageName, `webuix-${conversion}`);
          return;
        }
      } catch (error) {
        if (!this.iconDiagnostics.bridgeSampleLogged) {
          this.iconDiagnostics.bridgeSampleLogged = true;
          logger.warn('icon', 'WebUI X bridge sample failed', {
            packageName,
            error: String(error)
          });
        }
      }
    }

    this.iconFailures.add(packageName);
    this.handleIconNotFound(imgElement, loader, packageName);
    if (!this.iconDiagnostics.failureLogged) {
      this.iconDiagnostics.failureLogged = true;
      logger.warn('icon', 'WebUI X icon unavailable', {
        packageName,
        packageManagerAvailable: !!packageManager
      });
    }
  }

  logIconSuccess(packageName, source) {
    logger.debug('icon', 'Icon loaded', { packageName, source });
    if (!this.iconDiagnostics.successLogged) {
      this.iconDiagnostics.successLogged = true;
      logger.info('icon', 'First icon loaded', { packageName, source });
    }
  }

  normalizeIconString(raw) {
    if (typeof raw !== 'string') return '';
    let value = raw.trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      try {
        const parsed = JSON.parse(value);
        if (typeof parsed === 'string') value = parsed.trim();
      } catch (_) {}
    }
    if (!value || value === 'null' || value === 'undefined') return '';
    if (/^(data:image\/|blob:|https?:)/i.test(value)) return value;
    value = value.replace(/\s+/g, '');
    if (value.length < 32 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return '';
    let mime = 'image/png';
    if (value.startsWith('/9j/')) mime = 'image/jpeg';
    else if (value.startsWith('UklGR')) mime = 'image/webp';
    else if (value.startsWith('R0lG')) mime = 'image/gif';
    else if (value.startsWith('PHN2') || value.startsWith('PD94')) mime = 'image/svg+xml';
    return `data:${mime};base64,${value}`;
  }

  async convertWebUIXIcon(raw) {
    if (typeof raw === 'string') {
      return { url: this.normalizeIconString(raw), conversion: 'base64' };
    }
    if (!raw || (typeof raw !== 'object' && typeof raw !== 'function')) {
      return { url: '', conversion: 'empty' };
    }

    // WebUI X v438 exposes FileInputInterfaceStream.readChunk(), returning a
    // JSON byte array directly without requiring dynamic remote module import.
    if (typeof raw.readChunk === 'function') {
      const buffer = await this.readWebUIXInputStream(raw);
      if (!buffer || buffer.byteLength === 0) {
        return { url: '', conversion: 'empty-stream' };
      }
      return {
        url: `data:image/png;base64,${this.arrayBufferToBase64(buffer)}`,
        conversion: 'input-stream-direct'
      };
    }

    const wrap = await this.getWrapInputStream();
    if (typeof wrap !== 'function') {
      return { url: '', conversion: 'stream-wrapper-missing' };
    }
    const response = await wrap(raw);
    const buffer = await response.arrayBuffer();
    if (!buffer || buffer.byteLength === 0) {
      return { url: '', conversion: 'empty-stream' };
    }
    return {
      url: `data:image/png;base64,${this.arrayBufferToBase64(buffer)}`,
      conversion: 'input-stream-wrapper'
    };
  }

  async readWebUIXInputStream(stream) {
    const chunks = [];
    let total = 0;
    const chunkSize = 256 * 1024;
    const maxBytes = 8 * 1024 * 1024;
    try {
      while (true) {
        const encoded = await Promise.resolve(stream.readChunk(chunkSize));
        if (!encoded) break;
        const values = typeof encoded === 'string' ? JSON.parse(encoded) : encoded;
        if (!Array.isArray(values)) throw new Error('Invalid WebUI X stream chunk');
        const bytes = Uint8Array.from(values);
        if (bytes.byteLength === 0) break;
        total += bytes.byteLength;
        if (total > maxBytes) throw new Error('WebUI X icon stream exceeds 8 MiB');
        chunks.push(bytes);
      }
    } finally {
      try {
        if (typeof stream.close === 'function') stream.close();
      } catch (_) {}
    }

    const merged = new Uint8Array(total);
    let offset = 0;
    chunks.forEach((bytes) => {
      merged.set(bytes, offset);
      offset += bytes.byteLength;
    });
    return merged.buffer;
  }

  async getWrapInputStream() {
    try {
      if (typeof wrapInputStream === 'function') return wrapInputStream;
    } catch (_) {}
    if (typeof window !== 'undefined' && typeof window.wrapInputStream === 'function') {
      return window.wrapInputStream;
    }
    if (!this.wrapInputStreamPromise) {
      this.wrapInputStreamPromise = import(
        'https://mui.kernelsu.org/internal/assets/ext/wrapInputStream.mjs'
      ).then((mod) => mod.wrapInputStream || null).catch((error) => {
        logger.warn('icon', 'Failed to import WebUI X wrapInputStream', {
          error: String(error)
        });
        return null;
      });
    }
    return this.wrapInputStreamPromise;
  }

  arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
  }

  applyIconUrl(imgElement, loader, url) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        imgElement.onload = null;
        imgElement.onerror = null;
        if (ok) {
          if (loader) loader.style.display = 'none';
          const placeholderSvg = imgElement.parentElement?.querySelector('.icon-placeholder-svg');
          if (placeholderSvg) placeholderSvg.style.display = 'none';
          imgElement.style.opacity = '1';
        }
        resolve(ok);
      };
      imgElement.onload = () => finish(true);
      imgElement.onerror = () => finish(false);
      imgElement.src = url;
      if (imgElement.complete && imgElement.naturalWidth > 0) finish(true);
      setTimeout(() => finish(false), 5000);
    });
  }

  handleIconNotFound(imgElement, loader, packageName) {
    imgElement.style.opacity = '0';
    imgElement.removeAttribute('src');
    // Stop infinite shimmer animation when no bridge exists so battery/GPU stays idle,
    // revealing the subtle generic MD3 app glyph underneath (never letter monograms).
    if (loader) {
      loader.style.display = '';
      loader.classList.add('stopped');
    }
    logger.debug('icon', 'No WebUI X icon available; static placeholder shown', { packageName });
  }
}

export const iconLoader = new IconLoader();
