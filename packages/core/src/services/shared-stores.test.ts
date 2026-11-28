// Two stores on one file stand for two VS Code windows (or two copies of the app) sharing the local data folder:
// neither may save over what the other stored. And runs that overlap keep each other's runtime variables.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalStore, type Cipher } from '../engine/env/local-store';
import { CookieStore } from '../engine/cookies/cookie-store';
import type { RequestContext, Workspace } from '../engine/workspace/workspace';
import { EnvService } from './env-service';

const cipher: Cipher = {
  encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'),
  decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString()
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'yept-shared-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

describe('LocalStore shared by two processes', () => {
  it('keeps the secrets and settings each one stored', () => {
    const path = join(dir, 'local.json');
    const a = new LocalStore(path, cipher);
    const b = new LocalStore(path, cipher);
    a.setSecret('/c', 'dev', 'token', 'from-window-a');
    b.setSecret('/c', 'dev', 'password', 'from-window-b');
    a.setOverride('/c', 'dev', 'baseUrl', 'http://localhost:5000');
    b.setActiveEnv('/c', 'dev');

    for (const store of [a, b, new LocalStore(path, cipher)]) {
      expect(store.secrets('/c', 'dev')).toEqual({ token: 'from-window-a', password: 'from-window-b' });
      expect(store.overrides('/c', 'dev')).toEqual({ baseUrl: 'http://localhost:5000' });
      expect(store.activeEnv('/c')).toBe('dev');
    }
    expect(a.allSecretValues(['/c']).sort()).toEqual(['from-window-a', 'from-window-b']);
  });

  it('sees a secret the other one removed', () => {
    const path = join(dir, 'local.json');
    const a = new LocalStore(path, cipher);
    a.setSecret('/c', 'dev', 'token', 'first-value');
    const b = new LocalStore(path, cipher);
    b.setSecret('/c', 'dev', 'token', undefined);
    expect(a.secrets('/c', 'dev')).toEqual({});
  });
});

describe('CookieStore shared by two processes', () => {
  const persistent = (name: string): string => `${name}=1; Max-Age=3600; Path=/`;
  const names = (store: CookieStore): string[] => store.list('/c', 'dev').map((c) => c.name).sort();

  it('keeps the persistent cookies each one stored, and its own session cookies', () => {
    const path = join(dir, 'cookies.json');
    const a = new CookieStore(path, cipher);
    const b = new CookieStore(path, cipher);
    a.forRun('/c', 'dev').store('http://api.test/', [persistent('fromA'), 'sessionA=1; Path=/']);
    b.forRun('/c', 'dev').store('http://api.test/', [persistent('fromB'), 'sessionB=1; Path=/']);
    b.forRun('/other', 'dev').store('http://api.test/', [persistent('elsewhere')]);
    a.forRun('/c', 'dev').store('http://api.test/', [persistent('again')]);

    expect(names(a)).toEqual(['again', 'fromA', 'fromB', 'sessionA']);
    expect(names(b)).toEqual(['again', 'fromA', 'fromB', 'sessionB']);
    const reopened = new CookieStore(path, cipher);
    expect(names(reopened)).toEqual(['again', 'fromA', 'fromB']);
    expect(reopened.list('/other', 'dev').map((c) => c.name)).toEqual(['elsewhere']);
  });

  it('sees a cookie the other one removed or cleared', () => {
    const path = join(dir, 'cookies.json');
    const a = new CookieStore(path, cipher);
    a.forRun('/c', 'dev').store('http://api.test/', [persistent('one'), persistent('two')]);
    const b = new CookieStore(path, cipher);
    b.remove('/c', 'dev', { domain: 'api.test', path: '/', name: 'one' });
    expect(names(a)).toEqual(['two']);
    b.clear('/c', 'dev');
    expect(names(a)).toEqual([]);
    expect(a.forRun('/c', 'dev').header('http://api.test/')).toBe('');
  });
});

describe('EnvService.apply with overlapping runs', () => {
  const ws = { getEnvironment: () => ({ name: 'dev', variables: [] }), collectionDir: () => '/c' } as unknown as Workspace;
  const ctx = { collectionId: 'collection:c', collectionDir: '/c', collectionName: 'c', collection: { vars: [] }, folders: [], processEnv: {} } as unknown as RequestContext;
  const service = (): EnvService => new EnvService(() => ws, { userDataPath: () => dir, cipher });
  const runtime = async (env: EnvService): Promise<Record<string, string>> => (await env.forRun(ctx, 'dev')).layers.runtime;
  const updates = (map: Record<string, string>) => ({ runtime: map, session: {}, secrets: {} });

  it('keeps what another run stored while this one was going on', async () => {
    const env = service();
    env.apply('/c', 'dev', updates({ shared: 'old', stale: 'x' }));
    const startA = await runtime(env);
    const startB = await runtime(env);
    // Run A sets a token and removes `stale`; run B, started before A finished, changes `shared` and ends later.
    env.apply('/c', 'dev', updates({ shared: 'old', token: 'from-a' }), startA);
    env.apply('/c', 'dev', updates({ shared: 'new', stale: 'x', other: 'from-b' }), startB);
    expect(await runtime(env)).toEqual({ shared: 'new', token: 'from-a', other: 'from-b' });
  });

  it('keeps a variable set by hand during a run', async () => {
    const env = service();
    const start = await runtime(env);
    env.setRuntime('collection:c', 'dev', 'manual', 'kept');
    env.apply('/c', 'dev', updates({ fromRun: '1' }), start);
    expect(await runtime(env)).toEqual({ manual: 'kept', fromRun: '1' });
  });
});
