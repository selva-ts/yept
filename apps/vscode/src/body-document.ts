export { devToolsResult, previewResult } from '@yept/core/shared/body-preview';

/** Response bodies open as read-only documents on this scheme, served by the extension (never through the page). */
export const BODY_SCHEME = 'yept-body';

export type BodyLanguage = 'json' | 'xml' | 'html' | 'plaintext';

const HTML_START = /^﻿?\s*(?:<!--[\s\S]*?-->\s*)*<(?:!doctype\s+html|html[\s>])/i;
const XML_START = /^﻿?\s*<\?xml[\s?]/i;
const JSON_START = /^﻿?\s*[[{]/;
const EXTENSIONS: Record<BodyLanguage, string> = { json: 'json', xml: 'xml', html: 'html', plaintext: 'txt' };

/** The editor language for a body: from its content type, else from how it starts (a text/plain body may be JSON). */
export function bodyLanguage(contentType: string, start: string): BodyLanguage {
  if (/json/i.test(contentType)) return 'json';
  if (/html/i.test(contentType)) return 'html';
  if (/xml/i.test(contentType)) return 'xml';
  if (HTML_START.test(start)) return 'html';
  if (XML_START.test(start)) return 'xml';
  if (JSON_START.test(start)) return 'json';
  return 'plaintext';
}

/** The document path: the run id, then a file name made from the request name, with an extension for the language. */
export function bodyPath(runId: string, requestName: string, language: BodyLanguage): string {
  const name = requestName.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-').trim() || 'Response';
  return `/${encodeURIComponent(runId)}/${name} response.${EXTENSIONS[language]}`;
}

/** The run id in a document path made by bodyPath, or undefined. */
export function runIdOf(path: string): string | undefined {
  const match = /^\/([^/]+)\//.exec(path);
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
}
