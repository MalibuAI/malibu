// The /verify agent prompt and the release card quote Ed25519 public keys so a
// reader can check the signed files without trusting the page's scripts. Those
// copies must match the keys the signing scripts and the receipt checker pin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PINNED_PUBLIC_KEY_HEX as RELEASES_KEY } from '../scripts/sign-enclave-releases.mjs';
import { PINNED_PUBLIC_KEY_HEX as DENYLIST_KEY } from '../scripts/sign-enclave-denylist.mjs';
import { TRUSTED_SIGNERS } from '../src/verify-signers.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

const promptText = (html) => {
  const m = html.match(/<code id="agent-prompt-text">([\s\S]*?)<\/code>/);
  assert.ok(m, 'verify/index.html is missing the agent prompt');
  return m[1];
};

test('agent prompt quotes the pinned release, deny-list and receipt signer keys', () => {
  const prompt = promptText(read('verify/index.html'));
  assert.match(prompt, new RegExp(`releases file under public key ${RELEASES_KEY}\\b`));
  assert.match(prompt, new RegExp(`deny list under ${DENYLIST_KEY}\\b`));
  const signer = prompt.match(/public_key equals (\S+) \(base64\)/);
  assert.ok(signer, 'prompt must name the receipt signer key');
  assert.ok(TRUSTED_SIGNERS.some((s) => s.public_key === signer[1]), 'prompt signer key is not in TRUSTED_SIGNERS');
  // No other 64-hex value may appear, so a stale key cannot linger beside the right one.
  const hex = [...prompt.matchAll(/\b[0-9a-f]{64}\b/g)].map((m) => m[0]);
  assert.deepEqual(hex.sort(), [RELEASES_KEY, DENYLIST_KEY].sort());
});

test('release card on /verify and /network/ lists each signed file with its pinned key', () => {
  for (const rel of ['verify/index.html', 'network/index.html']) {
    const html = read(rel);
    for (const [name, key] of [['releases', RELEASES_KEY], ['denylist', DENYLIST_KEY]]) {
      const row = html.match(new RegExp(`<li><a href="/\\.well-known/malibu-enclave-${name}\\.json">[\\s\\S]*?</li>`));
      assert.ok(row, `${rel} is missing the ${name} row`);
      assert.ok(row[0].includes(`href="/.well-known/malibu-enclave-${name}.json.sig"`), `${rel} ${name} row must link the .sig`);
      assert.ok(row[0].includes(`<code class="verify-hex">${key}</code>`), `${rel} ${name} row key drifted from the pinned key`);
    }
  }
});
