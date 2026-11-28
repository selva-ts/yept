// Per-machine data that must never reach the repository: local overrides, secret values
// (encrypted by an injected cipher, Windows DPAPI via Electron safeStorage in the app), the active
// environment per collection, and TLS settings per environment.
import { readFileSync, existsSync, writeFileSync, renameSync, mkdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ClientCertificate, TlsSettings } from '../../shared/model';

export interface Cipher {
  encrypt(plain: string): string;
  decrypt(encrypted: string): string;
}

interface EnvLocal {
  overrides: Record<string, string>;
  /** Encrypted with the cipher. */
  secrets: Record<string, string>;
  tls: TlsSettings;
  /** Client certificate passphrases by host pattern, encrypted with the cipher. */
  certPassphrases?: Record<string, string>;
}

interface CollectionLocal {
  activeEnv?: string;
  envs: Record<string, EnvLocal>;
}

interface FileShape {
  version: 1;
  collections: Record<string, CollectionLocal>;
}

const DEFAULT_TLS: TlsSettings = { skipVerify: false, caFile: '' };

export class LocalStore {
  private data: FileShape = { version: 1, collections: {} };
  /** The file as this store last read or wrote it (see fileStamp). */
  private stamp = '';

  constructor(private path: string, private cipher: Cipher) {
    this.load();
  }

  /** Changes when the file is written: its modification time and size, '' when there is no file. */
  private fileStamp(): string {
    try {
      const s = statSync(this.path);
      return `${s.mtimeMs}:${s.size}`;
    } catch {
      return '';
    }
  }

  private load(): void {
    this.stamp = this.fileStamp();
    if (!existsSync(this.path)) {
      this.data = { version: 1, collections: {} };
      return;
    }
    try {
      const parsed = JSON.parse(readFileSync(this.path, 'utf8'));
      if (parsed?.version === 1 && parsed.collections) this.data = parsed;
    } catch {
      // A damaged file is replaced on the next save rather than blocking the app; secrets are re-entered.
    }
  }

  /**
   * Another window (the extension runs once per VS Code window) or another copy of the app may have written the file
   * since: take its version before reading or changing anything, so one never saves over the other's secrets.
   */
  private sync(): void {
    if (this.fileStamp() !== this.stamp) this.load();
  }

  // Keys are collection folders; Windows paths compare case-insensitively.
  private key(collectionDir: string): string {
    return process.platform === 'win32' ? collectionDir.toLowerCase() : collectionDir;
  }

  private col(collectionDir: string): CollectionLocal {
    this.sync();
    const k = this.key(collectionDir);
    this.data.collections[k] ??= { envs: {} };
    return this.data.collections[k];
  }

  private env(collectionDir: string, env: string): EnvLocal {
    const c = this.col(collectionDir);
    c.envs[env] ??= { overrides: {}, secrets: {}, tls: { ...DEFAULT_TLS } };
    return c.envs[env];
  }

  private save(): void {
    mkdirSync(dirname(this.path), { recursive: true });
    // A name of its own, so two processes saving at once never write into the same temp file.
    const tmp = `${this.path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    renameSync(tmp, this.path);
    this.stamp = this.fileStamp();
  }

  activeEnv(collectionDir: string): string | undefined {
    return this.col(collectionDir).activeEnv;
  }

  setActiveEnv(collectionDir: string, env: string | undefined): void {
    this.col(collectionDir).activeEnv = env;
    this.save();
  }

  overrides(collectionDir: string, env: string): Record<string, string> {
    return { ...this.env(collectionDir, env).overrides };
  }

  setOverride(collectionDir: string, env: string, name: string, value: string | undefined): void {
    const e = this.env(collectionDir, env);
    if (value === undefined) delete e.overrides[name];
    else e.overrides[name] = value;
    this.save();
  }

  /** Decrypted secret values. Only the main process ever holds these. */
  secrets(collectionDir: string, env: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.env(collectionDir, env).secrets)) {
      try {
        out[k] = this.cipher.decrypt(v);
      } catch {
        // Undecryptable (e.g. copied from another Windows account): treat as missing.
      }
    }
    return out;
  }

  secretNames(collectionDir: string, env: string): string[] {
    return Object.keys(this.env(collectionDir, env).secrets);
  }

  setSecret(collectionDir: string, env: string, name: string, value: string | undefined): void {
    const e = this.env(collectionDir, env);
    if (value === undefined || value === '') delete e.secrets[name];
    else e.secrets[name] = this.cipher.encrypt(value);
    this.save();
  }

  /** Applies several secret changes with one write (used after a run extracts tokens). */
  setSecrets(collectionDir: string, env: string, changes: Record<string, string | undefined>): void {
    const e = this.env(collectionDir, env);
    for (const [name, value] of Object.entries(changes)) {
      if (value === undefined || value === '') delete e.secrets[name];
      else e.secrets[name] = this.cipher.encrypt(value);
    }
    this.save();
  }

  /** Every decrypted secret value stored for these collections (for the pre-commit leak check). */
  allSecretValues(collectionDirs: string[]): string[] {
    this.sync();
    const out: string[] = [];
    for (const dir of collectionDirs) {
      const c = this.data.collections[this.key(dir)];
      for (const env of Object.keys(c?.envs ?? {})) out.push(...Object.values(this.secrets(dir, env)));
    }
    return out;
  }

  tls(collectionDir: string, env: string): TlsSettings {
    const e = this.env(collectionDir, env);
    const out: TlsSettings = { ...DEFAULT_TLS, ...e.tls };
    if (out.clientCertificates) out.clientCertificates = out.clientCertificates.map((c) => ({ ...c, hasPassphrase: !!e.certPassphrases?.[c.host] }));
    return out;
  }

  setTls(collectionDir: string, env: string, tls: TlsSettings): void {
    const e = this.env(collectionDir, env);
    const certs: ClientCertificate[] = [];
    for (const c of tls.clientCertificates ?? []) {
      const host = String(c.host ?? '').trim();
      if (!host || certs.some((x) => x.host === host)) continue;
      certs.push({ host, pfxFile: String(c.pfxFile ?? ''), certFile: String(c.certFile ?? ''), keyFile: String(c.keyFile ?? '') });
    }
    e.tls = { skipVerify: !!tls.skipVerify, caFile: String(tls.caFile ?? ''), ...(certs.length ? { clientCertificates: certs } : {}) };
    // A passphrase goes with its certificate.
    for (const host of Object.keys(e.certPassphrases ?? {})) if (!certs.some((c) => c.host === host)) delete e.certPassphrases![host];
    this.save();
  }

  /** Decrypted client certificate passphrases by host pattern. Only the main process ever holds these. */
  certPassphrases(collectionDir: string, env: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [host, v] of Object.entries(this.env(collectionDir, env).certPassphrases ?? {})) {
      try {
        out[host] = this.cipher.decrypt(v);
      } catch {
        // Undecryptable here: treat as missing.
      }
    }
    return out;
  }

  setCertPassphrase(collectionDir: string, env: string, host: string, passphrase: string | undefined): void {
    const e = this.env(collectionDir, env);
    if (!e.tls.clientCertificates?.some((c) => c.host === host)) throw new Error(`No client certificate for ${host} in this environment`);
    e.certPassphrases ??= {};
    if (passphrase) e.certPassphrases[host] = this.cipher.encrypt(passphrase);
    else delete e.certPassphrases[host];
    this.save();
  }

  renameEnv(collectionDir: string, from: string, to: string): void {
    const c = this.col(collectionDir);
    if (c.envs[from]) {
      c.envs[to] = c.envs[from];
      delete c.envs[from];
    }
    if (c.activeEnv === from) c.activeEnv = to;
    this.save();
  }

  deleteEnv(collectionDir: string, env: string): void {
    const c = this.col(collectionDir);
    delete c.envs[env];
    if (c.activeEnv === env) c.activeEnv = undefined;
    this.save();
  }
}
