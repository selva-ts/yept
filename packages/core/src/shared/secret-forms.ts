/**
 * A secret value as it can appear in what is sent or received: as typed, percent-encoded (a query value built by
 * Yept), as a URL's query keeps it, form-encoded (a URL-encoded body) and JSON-escaped (a JSON body). Masking and
 * redaction look for every form, so a value with spaces, quotes or symbols is hidden wherever it lands.
 */
export function secretForms(value: string): string[] {
  if (!value) return [];
  const forms = new Set([value]);
  const add = (make: () => string): void => {
    try {
      const form = make();
      if (form) forms.add(form);
    } catch {
      // A value that can't be encoded this way (a lone surrogate) can't appear in that form either.
    }
  };
  add(() => encodeURIComponent(value));
  add(() => {
    const u = new URL('http://x/');
    u.search = `?${value}`;
    return u.search.slice(1);
  });
  add(() => new URLSearchParams({ v: value }).toString().slice(2));
  add(() => JSON.stringify(value).slice(1, -1));
  return [...forms];
}
