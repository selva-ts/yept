import { describe, expect, it } from 'vitest';
import { scanForLeaks } from './leak-scan';

const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop';

describe('scanForLeaks', () => {
  it('finds a token on a later line after a Bearer token', () => {
    const text = `headers:\n  - name: Authorization\n    value: Bearer ${jwt}\n  - name: X-Other\n    value: ${jwt}\n`;
    expect(scanForLeaks([{ path: 'a.yml', text }]).map((f) => `${f.line} ${f.kind}`)).toEqual(['3 jwt', '5 jwt']);
  });

  it('gives the same findings on every scan', () => {
    const bearer = [{ path: 'a.yml', text: `value: Bearer ${jwt}\n` }];
    const bare = [{ path: 'b.yml', text: `    value: ${jwt}\n` }];
    scanForLeaks(bearer);
    expect(scanForLeaks(bare).map((f) => `${f.line} ${f.kind}`)).toEqual(['1 jwt']);
    scanForLeaks(bearer);
    expect(scanForLeaks(bare).map((f) => `${f.line} ${f.kind}`)).toEqual(['1 jwt']);
  });
});
