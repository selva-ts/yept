// Path parameter names taken literally, a part's content type kept to one line, a script worker that dies between
// jobs, and Git's sign-in explanation only for a real 403.
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyAuth, type RequestDoc } from '../../shared/model';
import { explainGitError } from '../git/git';
import { SandboxHost, type SandboxJob } from '../sandbox/host';
import { encodeMultipart } from './multipart';
import { prepare } from './runner';

const doc = (url: string, params: RequestDoc['params']): RequestDoc => ({
  name: 't', method: 'GET', url, params, headers: [],
  body: { mode: 'none', json: '', text: '', xml: '', formUrlEncoded: [], multipartForm: [] },
  auth: { ...emptyAuth(), mode: 'none' }, vars: { req: [], res: [] }, script: { req: '', res: '' }, tests: '', assertions: [], docs: '',
  settings: { encodeUrl: false, timeoutMs: 0, followRedirects: true, maxRedirects: 5, forwardAuthorizationHeader: false, sendCookies: true }
});
const path = (name: string, value: string) => ({ name, value, enabled: true, type: 'path' as const });

describe('path parameters', () => {
  it('matches a name with pattern characters as literal text', () => {
    const p = prepare(doc('http://api.test/items/:id.v2/:idxv2', [path('id.v2', 'one')]), {});
    expect(p.url).toBe('http://api.test/items/one/:idxv2');
  });

  it('does not fail on a name that is not a valid pattern', () => {
    expect(prepare(doc('http://api.test/a/:id(/b', [path('id(', 'x')]), {}).url).toBe('http://api.test/a/x/b');
  });

  it('puts the value in as it is, encoded', () => {
    expect(prepare(doc('http://api.test/a/:id', [path('id', "$&$1 it's")]), {}).url).toBe(`http://api.test/a/${encodeURIComponent("$&$1 it's")}`);
  });
});

describe('multipart part headers', () => {
  it('keeps a content type with line breaks on one line', async () => {
    const enc = encodeMultipart([{ name: 'a', type: 'text', value: 'x', contentType: 'text/plain\r\nX-Injected: 1' }], 'B');
    const chunks: Buffer[] = [];
    for await (const c of enc.stream()) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString('utf8');
    expect(body).toBe(['--B', 'Content-Disposition: form-data; name="a"', 'Content-Type: text/plain X-Injected: 1', '', 'x', '--B--', ''].join('\r\n'));
    expect(body.length).toBe(enc.length);
  });
});

describe('a script worker that stops between jobs', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const job: SandboxJob = { kind: 'pre-request', script: '', request: { method: 'GET', url: 'http://x/', headers: {} }, envVariables: {}, runtimeVariables: {}, collectionPath: '.', collectionName: '', processEnv: {} };
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

  it('reports a worker that cannot start, instead of stopping the process or waiting for the time limit', async () => {
    dir = mkdtempSync(join(tmpdir(), 'yept-sandbox-'));
    const worker = join(dir, 'worker.mjs');
    writeFileSync(worker, "throw new Error('cannot start');\n");
    const host = new SandboxHost(worker, { timeoutMs: 20_000, poolSize: 1 });
    // The worker fails while idle: nothing is waiting for it.
    await wait(1000);
    const started = Date.now();
    const r = await host.run(job);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Sandbox crashed/);
    expect(Date.now() - started).toBeLessThan(10_000);
    await host.close();
  });

  it('starts a new worker for the next job after one exits while idle', async () => {
    dir = mkdtempSync(join(tmpdir(), 'yept-sandbox-'));
    const worker = join(dir, 'worker.mjs');
    // Answers one job, then exits by itself. Its replacement answers the next.
    writeFileSync(worker, "import { parentPort } from 'node:worker_threads';\nparentPort.on('message', (job) => { parentPort.postMessage({ id: job.id, ok: true, logs: [], result: {} }); setTimeout(() => process.exit(0), 50); });\n");
    const host = new SandboxHost(worker, { timeoutMs: 20_000, poolSize: 1 });
    expect((await host.run(job)).ok).toBe(true);
    await wait(1000);
    const started = Date.now();
    expect((await host.run(job)).ok).toBe(true);
    expect(Date.now() - started).toBeLessThan(10_000);
    await host.close();
  });
});

describe('explainGitError', () => {
  const failed = (stderr: string) => ({ ok: false, code: 1, stdout: '', stderr });

  it('explains a 403 from the remote as a sign-in problem', () => {
    expect(explainGitError(failed('fatal: unable to access https://example.test/r.git/: The requested URL returned error: 403'), 'push')).toMatch(/could not sign in/);
  });

  it('does not read other numbers as a 403', () => {
    expect(explainGitError(failed("error: pathspec 'api/403-forbidden-case.yml' did not match any file(s) known to git"), 'stage')).toMatch(/Git stage failed/);
  });
});
