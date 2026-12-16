const {
  escapeHTML,
  readBoundedBody,
  readResendConfig,
  resendRequest,
  sendJSON,
  verifyUnsubscribeToken,
} = require('./_waitlist-shared');

function sendHTML(res, status, title, message, extraHTML = '') {
  const safeTitle = escapeHTML(title);
  const safeMsg = escapeHTML(message);
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.end(
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      `<title>${safeTitle}</title>` +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0B1620;color:#FAFBFF;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}a{color:#FF9A7A}button{margin-top:16px;padding:12px 22px;border:0;border-radius:10px;background:#FFC629;color:#101D29;font:inherit;font-weight:700;cursor:pointer}</style>' +
      `</head><body><main><h1>${safeTitle}</h1><p>${safeMsg}</p>${extraHTML}<p><a href="https://malibu.tech">Back to Malibu</a></p></main></body></html>`,
  );
}

function prefersHTML(req, isFormSubmission = false) {
  const accept = String((req && req.headers && req.headers.accept) || '').toLowerCase();
  if (accept.includes('application/json')) return false;
  if (accept.includes('text/html')) return true;
  return Boolean(isFormSubmission);
}

function extractBodyToken(raw) {
  if (!raw) return '';
  if (typeof raw === 'object' && !Buffer.isBuffer(raw) && !(raw instanceof Uint8Array)) {
    return typeof raw.token === 'string' ? raw.token : '';
  }
  const str = Buffer.isBuffer(raw) || raw instanceof Uint8Array
    ? Buffer.from(raw).toString('utf8')
    : String(raw);
  const trimmed = str.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed.token === 'string' ? parsed.token : '';
    } catch {
      return '';
    }
  }
  return new URLSearchParams(trimmed).get('token') || '';
}

function createUnsubscribeHandler(deps = {}) {
  const fetchImpl = deps.fetch || globalThis.fetch;
  const env = deps.env || process.env;
  const now = deps.now || (() => Date.now());

  return async function handler(req, res) {
    const isPost = req.method === 'POST';
    const isGet = req.method === 'GET';
    if (!isGet && !isPost) {
      res.setHeader('Allow', 'GET, POST');
      sendJSON(res, 405, { error: { code: 'method_not_allowed', message: 'Use GET or POST.' } });
      return;
    }

    const url = new URL(req.url || '/', 'https://malibu.tech');
    const contentType = String((req.headers && req.headers['content-type']) || '').toLowerCase();
    const isFormSubmission =
      isPost && !url.searchParams.has('token') && contentType.includes('application/x-www-form-urlencoded');

    const cfg = readResendConfig(env);
    if (!cfg.apiKey || !cfg.audienceId || !cfg.unsubscribeSecret) {
      if (isPost && !prefersHTML(req, isFormSubmission)) {
        sendJSON(res, 503, { error: { code: 'waitlist_unavailable', message: 'Unsubscribe is temporarily unavailable.' } });
      } else {
        sendHTML(res, 503, 'Temporarily unavailable', 'Please try again in a minute.');
      }
      return;
    }

    let token = url.searchParams.get('token') || '';
    if (!token && isPost) {
      try {
        const raw = await readBoundedBody(req);
        token = extractBodyToken(raw);
      } catch {
        if (prefersHTML(req, isFormSubmission)) {
          sendHTML(res, 400, 'Invalid link', 'This unsubscribe link is invalid or has expired.');
        } else {
          sendJSON(res, 400, { error: { code: 'invalid_token', message: 'Invalid or expired unsubscribe link.' } });
        }
        return;
      }
    }

    const verified = verifyUnsubscribeToken(token, cfg.unsubscribeSecret, now());
    if (!verified) {
      if (isPost && !prefersHTML(req, isFormSubmission)) {
        sendJSON(res, 400, { error: { code: 'invalid_token', message: 'Invalid or expired unsubscribe link.' } });
      } else {
        sendHTML(res, 400, 'Invalid link', 'This unsubscribe link is invalid or has expired.');
      }
      return;
    }

    // Never mutate state on GET so mail scanners and link prefetchers cannot
    // silently unsubscribe recipients; render a POST confirmation button.
    if (isGet) {
      const formHTML =
        '<form method="POST" action="/api/waitlist-unsubscribe">' +
        `<input type="hidden" name="token" value="${escapeHTML(token)}">` +
        '<button type="submit">Confirm unsubscribe</button></form>';
      sendHTML(
        res,
        200,
        'Unsubscribe from Malibu waitlist',
        'Click below to stop receiving waitlist emails from Malibu.',
        formHTML,
      );
      return;
    }

    const contactPath = `/audiences/${encodeURIComponent(cfg.audienceId)}/contacts/${encodeURIComponent(verified.email)}`;
    let patchRes;
    try {
      patchRes = await resendRequest(fetchImpl, cfg.apiKey, contactPath, {
        method: 'PATCH',
        body: { unsubscribed: true },
      });
    } catch {
      if (prefersHTML(req, isFormSubmission)) {
        sendHTML(res, 503, 'Temporarily unavailable', 'Please try again in a minute.');
      } else {
        sendJSON(res, 503, { error: { code: 'waitlist_unavailable', message: 'Could not update preference.' } });
      }
      return;
    }

    if (!patchRes.ok && patchRes.status !== 404) {
      if (prefersHTML(req, isFormSubmission)) {
        sendHTML(res, 503, 'Temporarily unavailable', 'Please try again in a minute.');
      } else {
        sendJSON(res, 503, { error: { code: 'waitlist_unavailable', message: 'Could not update preference.' } });
      }
      return;
    }

    if (prefersHTML(req, isFormSubmission)) {
      sendHTML(res, 200, "You're unsubscribed", 'You will not receive any further waitlist emails from Malibu.');
      return;
    }
    sendJSON(res, 200, { status: 'unsubscribed' });
  };
}

module.exports = createUnsubscribeHandler();
module.exports.createUnsubscribeHandler = createUnsubscribeHandler;
