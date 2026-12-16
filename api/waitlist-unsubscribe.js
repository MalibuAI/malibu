const {
  readResendConfig,
  resendRequest,
  sendJSON,
  verifyUnsubscribeToken,
} = require('./_waitlist-shared');

function sendHTML(res, status, title, message) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.end(
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      `<title>${title}</title>` +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0B1620;color:#FAFBFF;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}a{color:#FF9A7A}</style>' +
      `</head><body><main><h1>${title}</h1><p>${message}</p><p><a href="https://malibu.tech">Back to Malibu</a></p></main></body></html>`,
  );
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

    const cfg = readResendConfig(env);
    if (!cfg.apiKey || !cfg.audienceId || !cfg.unsubscribeSecret) {
      if (isPost) {
        sendJSON(res, 503, { error: { code: 'waitlist_unavailable', message: 'Unsubscribe is temporarily unavailable.' } });
      } else {
        sendHTML(res, 503, 'Temporarily unavailable', 'Please try again in a minute.');
      }
      return;
    }

    const url = new URL(req.url || '/', 'https://malibu.tech');
    const token = url.searchParams.get('token') || '';
    const verified = verifyUnsubscribeToken(token, cfg.unsubscribeSecret, now());
    if (!verified) {
      if (isPost) {
        sendJSON(res, 400, { error: { code: 'invalid_token', message: 'Invalid or expired unsubscribe link.' } });
      } else {
        sendHTML(res, 400, 'Invalid link', 'This unsubscribe link is invalid or has expired.');
      }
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
      if (isPost) {
        sendJSON(res, 503, { error: { code: 'waitlist_unavailable', message: 'Could not update preference.' } });
      } else {
        sendHTML(res, 503, 'Temporarily unavailable', 'Please try again in a minute.');
      }
      return;
    }

    if (!patchRes.ok && patchRes.status !== 404) {
      if (isPost) {
        sendJSON(res, 503, { error: { code: 'waitlist_unavailable', message: 'Could not update preference.' } });
      } else {
        sendHTML(res, 503, 'Temporarily unavailable', 'Please try again in a minute.');
      }
      return;
    }

    if (isPost) {
      sendJSON(res, 200, { status: 'unsubscribed' });
      return;
    }
    sendHTML(res, 200, "You're unsubscribed", 'You will not receive any further waitlist emails from Malibu.');
  };
}

module.exports = createUnsubscribeHandler();
module.exports.createUnsubscribeHandler = createUnsubscribeHandler;
