/* ============================================================================
 * Win-Notch 2.0 — Secure Credential Storage (Windows DPAPI via safeStorage)
 *
 * Stores API keys and sensitive tokens separately from win-notch-data.json,
 * encrypted at rest using Electron's OS-backed safeStorage. Never exposes raw
 * secret strings to renderer JavaScript.
 * ========================================================================== */

const fs = require('fs');
const path = require('path');

function maskSecret(secret) {
  if (typeof secret !== 'string' || !secret.trim()) return '';
  const s = secret.trim();
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 3)}••••${s.slice(-4)}`;
}

class SecureSettingsService {
  constructor(options = {}) {
    this.filePath = options.filePath;
    this.safeStorage = options.safeStorage || null;
    this.logger = options.logger || null;
    this.secrets = {}; // keyName -> { encrypted: true, value: base64 }
    this._load();
  }

  _log(level, msg, meta) {
    if (this.logger && typeof this.logger[level] === 'function') {
      this.logger[level]('secureSettings', msg, meta);
    }
  }

  isEncryptionAvailable() {
    try {
      return Boolean(this.safeStorage && typeof this.safeStorage.isEncryptionAvailable === 'function' && this.safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  _load() {
    if (!this.filePath) return;
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && typeof parsed.entries === 'object' && parsed.entries !== null) {
        this.secrets = parsed.entries;
      }
    } catch (err) {
      this._log('error', 'Failed to read secure settings vault', err);
      this.secrets = {};
    }
  }

  _save() {
    if (!this.filePath) return false;
    const dir = path.dirname(this.filePath);
    const tmpFile = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const payload = JSON.stringify({ version: 1, entries: this.secrets }, null, 2);
      fs.writeFileSync(tmpFile, payload, 'utf8');
      try {
        fs.renameSync(tmpFile, this.filePath);
      } catch {
        fs.copyFileSync(tmpFile, this.filePath);
        try { fs.unlinkSync(tmpFile); } catch {}
      }
      return true;
    } catch (err) {
      try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {}
      this._log('error', 'Failed to persist secure settings vault', err);
      return false;
    }
  }

  setSecret(keyName, plainValue) {
    const key = String(keyName || '').trim();
    if (!key) return { ok: false, error: 'Invalid secret key name.' };
    if (plainValue === null || plainValue === undefined || String(plainValue).trim() === '') {
      return this.deleteSecret(key);
    }

    if (!this.isEncryptionAvailable()) {
      this._log('warn', `Refused to store plaintext secret "${key}" because OS encryption is unavailable.`);
      return { ok: false, error: 'OS credential encryption is unavailable in this session.' };
    }

    try {
      const trimmed = String(plainValue).trim();
      const buf = this.safeStorage.encryptString(trimmed);
      this.secrets[key] = {
        encrypted: true,
        value: buf.toString('base64'),
        hint: maskSecret(trimmed),
        updatedAt: Date.now(),
      };
      const saved = this._save();
      return { ok: saved, maskedPreview: this.secrets[key].hint };
    } catch (err) {
      this._log('error', `Failed to encrypt secret "${key}"`, err);
      return { ok: false, error: 'Failed to encrypt credential.' };
    }
  }

  /**
   * Main-process-only secret retrieval. Never forward return value over IPC.
   */
  getSecret(keyName) {
    const key = String(keyName || '').trim();
    const entry = this.secrets[key];
    if (!entry || !entry.encrypted || !entry.value) return null;
    if (!this.isEncryptionAvailable()) return null;
    try {
      const buf = Buffer.from(entry.value, 'base64');
      return this.safeStorage.decryptString(buf);
    } catch (err) {
      this._log('error', `Failed to decrypt secret "${key}"`, err);
      return null;
    }
  }

  deleteSecret(keyName) {
    const key = String(keyName || '').trim();
    if (key in this.secrets) {
      const previous=this.secrets[key];
      delete this.secrets[key];
      if(!this._save()){
        this.secrets[key]=previous;
        return {ok:false};
      }
    }
    return { ok: true };
  }

  /**
   * Safe summary suitable for IPC/renderer display without exposing secret values.
   */
  getStatus(keyName) {
    const key = String(keyName || '').trim();
    const entry = this.secrets[key];
    return {
      encryptionAvailable: this.isEncryptionAvailable(),
      hasSecret: Boolean(entry && entry.encrypted && entry.value),
      maskedPreview: entry?.hint || '',
      updatedAt: entry?.updatedAt || null,
    };
  }
}

module.exports = {
  SecureSettingsService,
  maskSecret,
};
