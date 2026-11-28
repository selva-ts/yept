// Results as a page gets them: a large text body cut to its start, so it never crosses to the page whole. The host
// keeps the body and hands it over when asked (the desktop app's "Show whole response", the extension's editor).
import { LARGE_BODY_CHARS, type RunResult } from './model';

/**
 * The result as the page gets it. A text body longer than `limit` characters is cut to its start and marked as a
 * preview, so a large body never crosses to the page whole; the host keeps it.
 */
export function previewResult<T extends RunResult>(result: T, limit = LARGE_BODY_CHARS): T {
  const { body } = result;
  if (body.binary || body.text.length <= limit) return result;
  // Never end on the first half of a surrogate pair.
  const end = /[\uD800-\uDBFF]/.test(body.text[limit - 1] ?? '') ? limit - 1 : limit;
  return { ...result, body: { ...body, text: body.text.slice(0, end), preview: true } };
}

// Dev Tools shows the first 64 KB of a body; one more character lets it mark the cut.
const DEV_TOOLS_BODY_CHARS = 64 * 1024 + 1;

/**
 * The result as Dev Tools and the collection runner get it: bodies (including those of requests a script sent) cut to
 * what Dev Tools shows, so runs kept for the view stay small.
 */
export function devToolsResult(result: RunResult): RunResult {
  const cut = previewResult(result, DEV_TOOLS_BODY_CHARS);
  if (!cut.scriptRequests?.length) return cut;
  return { ...cut, scriptRequests: cut.scriptRequests.map((c) => ({ ...c, result: previewResult(c.result, DEV_TOOLS_BODY_CHARS) })) };
}
