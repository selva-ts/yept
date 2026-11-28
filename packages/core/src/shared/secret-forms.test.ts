import { describe, expect, it } from 'vitest';
import { secretForms } from './secret-forms';
import { redactText } from '../engine/history/redact';

describe('secretForms', () => {
  it('is the value alone when no encoding changes it', () => {
    expect(secretForms('abc123-token_value')).toEqual(['abc123-token_value']);
    expect(secretForms('')).toEqual([]);
  });

  it('covers a value as a query value, in a URL, in a form body and in JSON', () => {
    const forms = secretForms('p@ss "w0rd"!');
    expect(forms).toContain('p@ss "w0rd"!');
    expect(forms).toContain(encodeURIComponent('p@ss "w0rd"!'));
    expect(forms).toContain(new URL('http://x/?p@ss "w0rd"!').search.slice(1));
    expect(forms).toContain(new URLSearchParams({ v: 'p@ss "w0rd"!' }).toString().slice(2));
    expect(forms).toContain('p@ss \\"w0rd\\"!');
  });
});

describe('redactText with encoded secrets', () => {
  const secrets = [{ name: 'password', value: 'p@ss w0rd!' }];

  it('redacts the secret in a form body, a query string and a JSON body', () => {
    const form = new URLSearchParams({ user: 'a', password: 'p@ss w0rd!' }).toString();
    expect(redactText(form, secrets)).toBe('user=a&password=«secret:password»');
    expect(redactText(`https://api.test/login?p=${encodeURIComponent('p@ss w0rd!')}`, secrets)).toBe('https://api.test/login?p=«secret:password»');
    expect(redactText(new URL('https://api.test/login?p=p@ss w0rd!').href, secrets)).toBe('https://api.test/login?p=«secret:password»');
    expect(redactText(JSON.stringify({ password: 'say "p@ss"' }), [{ name: 'password', value: 'say "p@ss"' }])).toBe('{"password":"«secret:password»"}');
  });

  it('still leaves values under four characters alone', () => {
    expect(redactText('a b c', [{ name: 'x', value: 'a b' }])).toBe('a b c');
  });
});
