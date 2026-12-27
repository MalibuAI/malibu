import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readStoredReferral } from '../src/referral-attribution.mjs';

const authSource = fs.readFileSync(fileURLToPath(new URL('../console/auth.js', import.meta.url)), 'utf8');
const { startEmailOtpSignIn, verifyEmailOtpSignIn } = await import(
  `data:text/javascript;base64,${Buffer.from(authSource).toString('base64')}`
);

test('startEmailOtpSignIn posts normalized email and returns challenge', async () => {
  let captured = null;
  const challenge = await startEmailOtpSignIn('  Alice@Gmail.com ', {
    origin: 'https://api.example.test',
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response(JSON.stringify({ challenge_id: 'eotp_123', expires_in: 600 }), { status: 200 });
    },
  });
  assert.equal(captured.url, 'https://api.example.test/v1/auth/email/start');
  assert.equal(captured.init.method, 'POST');
  assert.deepEqual(JSON.parse(captured.init.body), { email: 'alice@gmail.com' });
  assert.deepEqual(challenge, { challengeId: 'eotp_123', expiresIn: 600, email: 'alice@gmail.com' });
});

test('startEmailOtpSignIn rejects invalid email and surfaces backend errors', async () => {
  await assert.rejects(() => startEmailOtpSignIn('not-an-email'), /valid email/);
  await assert.rejects(
    () => startEmailOtpSignIn('alice@gmail.com', {
      fetchImpl: async () => new Response(JSON.stringify({ error: { code: 'email_auth_rate_limited' } }), { status: 429 }),
    }),
    /Too many attempts/,
  );
});

test('verifyEmailOtpSignIn strips non-digits, sends referral fields, and returns issued key', async () => {
  let captured = null;
  const res = await verifyEmailOtpSignIn(
    { challengeId: 'eotp_123', email: 'Alice@Gmail.com', code: '123 456', ref: 'partner1', firstClickAt: '2026-12-01T00:00:00Z' },
    {
      origin: 'https://api.example.test',
      fetchImpl: async (url, init) => {
        captured = { url, init };
        return new Response(JSON.stringify({ api_key: 'mp_test_key', is_new_account: false, linked_existing_account: true }), { status: 200 });
      },
    },
  );
  assert.equal(captured.url, 'https://api.example.test/v1/auth/email/verify');
  assert.deepEqual(JSON.parse(captured.init.body), {
    challenge_id: 'eotp_123',
    email: 'alice@gmail.com',
    code: '123456',
    ref: 'partner1',
    first_click_at: '2026-12-01T00:00:00Z',
  });
  assert.equal(res.api_key, 'mp_test_key');
  assert.equal(res.linked_existing_account, true);
});

test('verifyEmailOtpSignIn rejects bad code length and maps locked error', async () => {
  await assert.rejects(
    () => verifyEmailOtpSignIn({ challengeId: 'eotp_123', email: 'alice@gmail.com', code: '123' }),
    /6-digit code/,
  );
  await assert.rejects(
    () => verifyEmailOtpSignIn(
      { challengeId: 'eotp_123', email: 'alice@gmail.com', code: '000000' },
      { fetchImpl: async () => new Response(JSON.stringify({ error: { code: 'email_code_locked' } }), { status: 429 }) },
    ),
    /Too many wrong codes/,
  );
});

test('console/index.html wires Email OTP controls, referral code, and separated post-verify UI handling', () => {
  const html = fs.readFileSync(fileURLToPath(new URL('../console/index.html', import.meta.url)), 'utf8');
  assert.match(html, /import\s*\{[^}]*readStoredReferral[^}]*\}\s*from\s*'\.\.\/src\/referral-attribution\.mjs'/);
  assert.match(html, /ref:\s*storedRef\?\.code\s*\|\|\s*''/);
  assert.match(html, /emailOtpResendBtn\.disabled\s*=\s*busy/);
  assert.match(html, /if\s*\(emailOtpBusy\)\s*return;/);
  const saveIdx = html.indexOf('saveKey(res.api_key);');
  const catchIdx = html.indexOf("setEmailOtpStatus(err?.message || 'Invalid verification code.', true);");
  assert.ok(catchIdx > 0 && saveIdx > catchIdx, 'saveKey must run outside the verify network catch block');
});

test('readStoredReferral returns code and firstClickAt fields consumed by Email OTP', () => {
  const rec = readStoredReferral({
    storage: {
      getItem: () => JSON.stringify({ code: 'partner1', firstClickAt: '2026-12-20T00:00:00Z', landingPath: '/' }),
      removeItem: () => {},
    },
    cookieStr: '',
    nowMs: Date.parse('2026-12-26T00:00:00Z'),
  });
  assert.equal(rec.code, 'partner1');
  assert.equal(rec.firstClickAt, '2026-12-20T00:00:00Z');
});
