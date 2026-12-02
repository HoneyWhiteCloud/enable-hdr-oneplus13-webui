// ============================================================================
//HDR WebUI Batched Logger — Base64 Shell-Safe JSONL Logger
// ============================================================================
// Buffers non-debug log entries in memory and flushes them in batches via a
// single Base64 shell append so startup/UI interactions never spawn dozens of
// separate su processes.

import { exec } from './assets/kernelsu.js';

const MODULE_DIR = '/data/adb/modules/enable-hdr-oneplus13-webui';
const LOG_PATH = `${MODULE_DIR}/webui.log`;
const FLUSH_DELAY_MS = 600;

function hasKsuBridge() {
  return typeof ksu !== 'undefined' && typeof ksu?.exec === 'function';
}

export function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(String(str));
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

class BatchedLogger {
  constructor() {
    this.sessionId = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    this.startTime = Date.now();
    this.buffer = [];
    this.flushTimer = null;
    this.writeQueue = Promise.resolve();
    this.fileResetPending = true;
    this.monitoringStarted = false;
    this.startMonitoring();
  }

  startMonitoring() {
    if (this.monitoringStarted || typeof window === 'undefined') return;
    this.monitoringStarted = true;

    window.addEventListener('error', (event) => {
      this.writeLog('ERROR', 'Uncaught error', {
        message: event.error?.message || event.message,
        filename: event.filename,
        lineno: event.lineno
      });
      this.flush();
    });

    window.addEventListener('unhandledrejection', (event) => {
      this.writeLog('ERROR', 'Unhandled rejection', {
        reason: String(event.reason)
      });
      this.flush();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.flush();
    });

    window.addEventListener('beforeunload', () => {
      this.writeLog('SERVICE', 'WebUI session closing');
      this.flush();
    });
  }

  writeLog(stage, message, data = null) {
    const entry = {
      ts: new Date().toISOString(),
      sid: this.sessionId,
      stage: stage || 'INFO',
      msg: message || '',
      data: data === undefined ? null : data
    };

    if (entry.stage === 'DEBUG') {
      return Promise.resolve();
    }

    if (!hasKsuBridge()) {
      return Promise.resolve();
    }

    this.buffer.push(JSON.stringify(entry) + '\n');

    if (entry.stage === 'ERROR') {
      return this.flush();
    }

    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        this.flush();
      }, FLUSH_DELAY_MS);
    }
    return Promise.resolve();
  }

  flush() {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!hasKsuBridge() || (this.buffer.length === 0 && !this.fileResetPending)) {
      return this.writeQueue;
    }

    const payload = this.buffer.join('');
    this.buffer.length = 0;
    const resetFirst = this.fileResetPending;
    this.fileResetPending = false;

    const run = async () => {
      const encoded = utf8ToBase64(payload);
      const op = resetFirst
        ? `mkdir -p "${MODULE_DIR}" && printf "%s" "${encoded}" | base64 -d > "${LOG_PATH}"`
        : `printf "%s" "${encoded}" | base64 -d >> "${LOG_PATH}"`;
      const result = await exec(`sh -c '${op}'`);
      if (result?.errno !== 0) {
        throw new Error(result?.stderr || 'base64 log write failed');
      }
    };

    const next = this.writeQueue.then(run, run).catch(() => {});
    this.writeQueue = next;
    return next;
  }

  getStats() {
    return {
      sessionId: this.sessionId,
      uptimeMs: Date.now() - this.startTime,
      logPath: LOG_PATH
    };
  }
}

export const simpleLogger = new BatchedLogger();

export function fileLog(stage, msg, data) {
  return simpleLogger.writeLog(stage, msg, data);
}

export const logger = {
  debug: (stage, msg, data) => simpleLogger.writeLog('DEBUG', `${stage}: ${msg}`, data),
  info: (stage, msg, data) => simpleLogger.writeLog('INFO', `${stage}: ${msg}`, data),
  warn: (stage, msg, data) => simpleLogger.writeLog('WARN', `${stage}: ${msg}`, data),
  error: (stage, msg, data) => simpleLogger.writeLog('ERROR', `${stage}: ${msg}`, data),
  flush: () => simpleLogger.flush(),
  getStats: () => simpleLogger.getStats()
};

export async function clearLogOnStartup() {
  simpleLogger.writeLog('SERVICE', 'WebUI started', {
    ua: typeof navigator !== 'undefined' ? navigator.userAgent : ''
  });
}

export default simpleLogger;
