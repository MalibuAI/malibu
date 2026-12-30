import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

import {
  readStoredReferral,
  REFERRAL_STORAGE_KEY,
} from '../src/referral-attribution.mjs';
import {
  buildWalletDiscoveryList,
  clearWalletAuthSession,
  connectWalletAccount,
  discoverWalletProviders,
  encodeBase58,
  encodeSolanaSignature,
  findEvmProviderForWallet,
  readWalletAuthSession,
  signChallengeWithWallet,
  signInWithWallet,
  ensureEvmBaseChain,
  utf8ToHex,
  WALLET_SESSION_STORAGE_KEY,
} from '../src/wallet-auth.mjs';

function makeMemoryStorage() {
  const data = new Map();
  return {
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { data.set(k, String(v)); },
    removeItem(k) { data.delete(k); },
  };
}

test('discoverWalletProviders detects Phantom Solana, Phantom EVM, MetaMask, Rabby, Coinbase via EIP-6963 and globals', async () => {
  const listeners = new Map();
  const fakeWindow = {
    phantom: {
      solana: {
        isPhantom: true,
        connect: async () => ({ publicKey: { toBase58: () => '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin' } }),
        signMessage: async () => ({ signature: new Uint8Array(64).fill(7) }),
      },
      ethereum: { isPhantom: true, request: async () => [] },
    },
    ethereum: {
      providers: [
        { isMetaMask: true, request: async () => [] },
        { isRabby: true, request: async () => [] },
      ],
    },
    coinbaseWalletExtension: { isCoinbaseWallet: true, request: async () => [] },
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      if (evt.type === 'eip6963:requestProvider') {
        const rabbyEip6963 = { request: async () => ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'] };
        const phantomEip6963 = { isPhantom: true, request: async () => ['0xEIP6963Phantom'] };
        for (const fn of listeners.get('eip6963:announceProvider') || []) {
          fn({ detail: { info: { rdns: 'io.rabby', name: 'Rabby' }, provider: rabbyEip6963 } });
          fn({ detail: { info: { rdns: 'app.phantom', name: 'Phantom' }, provider: phantomEip6963 } });
        }
      }
      return true;
    },
  };

  const res = await discoverWalletProviders({ windowObj: fakeWindow, eip6963WaitMs: 5 });
  const ids = res.detected.map((w) => w.id);
  assert.deepEqual(ids, ['phantom-solana', 'phantom-evm', 'metamask', 'rabby', 'coinbase']);
  assert.equal(res.solana.length, 1);
  assert.equal(res.evm.length, 4);

  const chosenPhantom = await findEvmProviderForWallet({ walletId: 'phantom-evm' }, fakeWindow);
  assert.deepEqual(await chosenPhantom.request({ method: 'eth_accounts' }), ['0xEIP6963Phantom']);
  const chosenRabby = await findEvmProviderForWallet({ walletId: 'rabby' }, fakeWindow);
  assert.deepEqual(await chosenRabby.request({ method: 'eth_accounts' }), ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed']);
});

test('signInWithWallet completes Solana SIWS, binds referral, and persists wallet session', async () => {
  // Yesterday, inside the 90-day referral window.
  const firstClickAt = new Date(Date.now() - 86_400_000).toISOString();
  const storage = makeMemoryStorage();
  storage.setItem(REFERRAL_STORAGE_KEY, JSON.stringify({
    code: 'creator7',
    firstClickAt,
    attributed: false,
  }));

  const solAddr = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
  const wallet = {
    id: 'phantom-solana',
    name: 'Phantom',
    chain: 'solana',
    badge: 'Solana',
    installed: true,
    provider: {
      connect: async () => ({ publicKey: { toBase58: () => solAddr } }),
      signMessage: async (bytes) => {
        assert.match(new TextDecoder().decode(bytes), /malibu\.tech wants you to sign in/);
        return { signature: new Uint8Array(64).fill(9) };
      },
    },
  };

  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.endsWith('/challenge')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          domain: 'malibu.tech',
          chain: 'solana',
          address: solAddr,
          nonce: '0123456789abcdef0123456789abcdef',
          message: `malibu.tech wants you to sign in with your Solana account:\n${solAddr}`,
        }),
      };
    }
    if (url.endsWith('/verify')) {
      assert.equal(body.ref, 'creator7');
      assert.equal(body.first_click_at, firstClickAt);
      assert.equal(body.signature, encodeSolanaSignature(new Uint8Array(64).fill(9)));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          api_key: 'mp_sol_test_12345',
          account_id: 'acct_sol_1',
          chain: 'solana',
          address: solAddr,
          daily_tokens_limit: 0,
          billing_class: 'prepaid',
          referral_code: 'myref01',
        }),
      };
    }
    throw new Error(`unexpected URL ${url}`);
  };

  let savedKey = '';
  const result = await signInWithWallet(wallet, {
    apiBase: '/api/mp',
    fetchImpl,
    storage,
    onSaveKey: (k) => { savedKey = k; return true; },
  });

  assert.equal(savedKey, 'mp_sol_test_12345');
  assert.equal(result.referral_code, 'myref01');
  assert.equal(calls.length, 2);
  const sess = readWalletAuthSession(storage);
  assert.equal(sess?.chain, 'solana');
  assert.equal(sess?.address, solAddr);
  assert.equal(sess?.walletId, 'phantom-solana');
  assert.equal(readStoredReferral({ storage })?.attributed, true);

  clearWalletAuthSession(storage);
  assert.equal(readWalletAuthSession(storage), null);
  assert.equal(storage.getItem(WALLET_SESSION_STORAGE_KEY), null);
});

test('signInWithWallet completes EVM SIWE via hex personal_sign', async () => {
  const storage = makeMemoryStorage();
  const evmAddr = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  const msgText = `malibu.tech wants you to sign in with your Ethereum account:\n${evmAddr}`;
  let seenPersonalSignParams = null;

  const wallet = buildWalletDiscoveryList({
    windowObj: {
      ethereum: {
        isMetaMask: true,
        request: async ({ method, params }) => {
          if (method === 'eth_requestAccounts') return [evmAddr.toLowerCase()];
          if (method === 'eth_chainId') return '0x2105';
          if (method === 'personal_sign') {
            seenPersonalSignParams = params;
            return '0x' + 'ab'.repeat(64) + '1b';
          }
          throw new Error(`unexpected method ${method}`);
        },
      },
    },
  }).detected[0];

  assert.equal(wallet.id, 'metamask');
  const fetchImpl = async (url) => {
    if (url.endsWith('/challenge')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          domain: 'malibu.tech',
          chain: 'evm',
          chain_id: 8453,
          address: evmAddr,
          nonce: 'fedcba9876543210fedcba9876543210',
          message: msgText,
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        api_key: 'mp_evm_test_999',
        account_id: 'acct_evm_1',
        chain: 'evm',
        address: evmAddr,
        daily_tokens_limit: 0,
        billing_class: 'prepaid',
      }),
    };
  };

  await signInWithWallet(wallet, { fetchImpl, storage });
  assert.deepEqual(seenPersonalSignParams, [utf8ToHex(msgText), evmAddr]);
  assert.equal(readWalletAuthSession(storage)?.chain, 'evm');
});

test('inferPlan distinguishes zero daily_tokens_limit prepaid wallet accounts from free 1M quota', async () => {
  const src = await fs.readFile(new URL('../console/api.js', import.meta.url), 'utf8');
  const match = src.match(/export function inferPlan\(usage\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'inferPlan function exists in console/api.js');
  const formatTokenCount = (n) => (n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));
  const fn = new Function('formatTokenCount', `${match[0].replace(/^export /, '')}\nreturn inferPlan;`)(formatTokenCount);

  const prepaid = fn({ quota: { daily_tokens_limit: 0 }, billing_class: 'prepaid' });
  assert.equal(prepaid.id, 'prepaid');
  assert.equal(prepaid.label, 'Prepaid USDC');

  const prepaidZeroOnly = fn({ quota: { daily_tokens_limit: 0 } });
  assert.equal(prepaidZeroOnly.id, 'prepaid');

  const free = fn({ quota: { daily_tokens_limit: 1000000 } });
  assert.equal(free.id, 'free');

  const fallback = fn({});
  assert.equal(fallback.id, 'free');
});

test('console modal and /affiliate/ embed wallet sign-in cleanly without disturbing guard invariants', async () => {
  const [consoleHtml, affiliateHtml] = await Promise.all([
    fs.readFile(new URL('../console/index.html', import.meta.url), 'utf8'),
    fs.readFile(new URL('../affiliate/index.html', import.meta.url), 'utf8'),
  ]);
  assert.match(consoleHtml, /data-wallet-signin/);
  assert.match(consoleHtml, /data-wallet-buttons/);
  assert.match(affiliateHtml, /id="aff-wallet-buttons"/);
  assert.match(affiliateHtml, /id="aff-wallet-status"/);
});

test('encodeSolanaSignature & connectWalletAccount handle ArrayBuffer/DataView/Uint8Array payloads without corruption', async () => {
  const bytes = Uint8Array.from({ length: 64 }, (_, i) => (i * 7 + 3) & 0xff);
  const expectedB64 = encodeSolanaSignature(bytes);

  // ArrayBuffer
  assert.equal(encodeSolanaSignature(bytes.buffer.slice(0)), expectedB64);

  // Non-zero byteOffset DataView over larger buffer
  const padded = new Uint8Array(80);
  padded.set(bytes, 10);
  const dv = new DataView(padded.buffer, 10, 64);
  assert.equal(encodeSolanaSignature(dv), expectedB64);

  // Multi-byte TypedArray (Uint16Array view over same 64 bytes)
  const u16 = new Uint16Array(padded.buffer, 10, 32);
  assert.equal(encodeSolanaSignature(u16), expectedB64);

  // Uint8Array publicKey in Solana connect() encodes via Base58
  const pkBytes = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
  const res = await connectWalletAccount({
    name: 'Phantom',
    chain: 'solana',
    provider: { connect: async () => ({ publicKey: pkBytes }), signMessage: async () => {} },
  });
  assert.equal(res.address, encodeBase58(pkBytes));
});

test('buildWalletDiscoveryList preserves distinct extra EIP-6963 wallets & findEvmProviderForWallet stays strict to session walletId', async () => {
  const pA = { request: async () => ['0xA'] };
  const pB = { request: async () => ['0xB'] };
  const fakeWindow = { ethereum: { isMetaMask: true, request: async () => ['0xMM'] } };
  const list = buildWalletDiscoveryList({
    windowObj: fakeWindow,
    eip6963Details: [
      { info: { rdns: 'io.wallet.alpha', name: 'Alpha Wallet' }, provider: pA },
      { info: { rdns: 'io.wallet.beta', name: 'Beta Wallet' }, provider: pB },
    ],
  });
  const extraIds = list.detected.filter((w) => w.id.startsWith('browser-evm')).map((w) => w.id);
  assert.deepEqual(extraIds, ['browser-evm:io.wallet.alpha', 'browser-evm:io.wallet.beta']);

  // Missing signed-in EVM wallet returns null instead of falling back to MetaMask.
  const strictMissing = await findEvmProviderForWallet({ chain: 'evm', walletId: 'rabby' }, fakeWindow);
  assert.equal(strictMissing, null);
});

test('signInWithWallet rejects mismatched challenge domain/address BEFORE calling signMessage and respects referral_attributed=false', async () => {
  const storage = makeMemoryStorage();
  storage.setItem(REFERRAL_STORAGE_KEY, JSON.stringify({ code: 'ref1', attributed: false }));

  let signed = false;
  const solAddr = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
  const wallet = {
    id: 'phantom-solana',
    name: 'Phantom',
    chain: 'solana',
    installed: true,
    provider: {
      connect: async () => ({ publicKey: { toBase58: () => solAddr } }),
      signMessage: async () => { signed = true; return { signature: new Uint8Array(64).fill(1) }; },
    },
  };

  await assert.rejects(
    () => signInWithWallet(wallet, {
      storage,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          domain: 'evil.example',
          chain: 'solana',
          address: solAddr,
          nonce: 'n1',
          message: 'bad domain',
        }),
      }),
    }),
    /domain/,
  );
  assert.equal(signed, false, 'signMessage must never be invoked when challenge domain mismatches');

  // Transient referral failure (referral_attributed: false) keeps referral unattributed locally so Console retries later.
  await signInWithWallet(wallet, {
    storage,
    fetchImpl: async (url) => {
      if (url.endsWith('/challenge')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ domain: 'malibu.tech', chain: 'solana', address: solAddr, nonce: 'n2', message: 'ok' }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ api_key: 'mp_k', chain: 'solana', address: solAddr, referral_attributed: false }),
      };
    },
  });
  assert.equal(readStoredReferral({ storage })?.attributed, false);
});

test('quotaPct returns 0 when daily_tokens_limit is 0', async () => {
  const src = await fs.readFile(new URL('../console/api.js', import.meta.url), 'utf8');
  const match = src.match(/export function quotaPct\(usage\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'quotaPct function exists');
  const fn = new Function(`${match[0].replace(/^export /, '')}\nreturn quotaPct;`)();
  assert.equal(fn({ quota: { daily_tokens_limit: 0, daily_tokens_used: 5000 } }), 0);
  assert.equal(fn({ quota: { daily_tokens_used: 500000 } }), 50);
});

test('signChallengeWithWallet switches EVM provider to Base 0x2105 when SIWE specifies 8453 and skips otherwise', async () => {
  const seen = [];
  const wallet = {
    id: 'phantom-evm',
    chain: 'evm',
    provider: {
      request: async ({ method, params }) => {
        seen.push([method, params]);
        if (method === 'eth_chainId') return '0x1';
        if (method === 'wallet_switchEthereumChain') return null;
        if (method === 'personal_sign') return '0xsig_base';
        throw new Error(`unexpected ${method}`);
      },
    },
  };
  const sig = await signChallengeWithWallet(wallet, 'malibu.tech\nChain ID: 8453\nNonce: abc', '0xD3aCC7f287E4896096f71F59619F50e91465176C');
  assert.equal(sig, '0xsig_base');
  assert.deepEqual(seen.map((x) => x[0]), ['eth_chainId', 'wallet_switchEthereumChain', 'personal_sign']);
  assert.deepEqual(seen[1][1], [{ chainId: '0x2105' }]);

  const seen2 = [];
  await signChallengeWithWallet(
    {
      ...wallet,
      provider: {
        request: async ({ method, params }) => {
          seen2.push([method, params]);
          if (method === 'eth_chainId') return '0x1';
          if (method === 'wallet_switchEthereumChain') return null;
          return '0xsig_cid';
        },
      },
    },
    'plain challenge',
    '0xD3aCC7f287E4896096f71F59619F50e91465176C',
    { chainId: 8453 },
  );
  assert.deepEqual(seen2.map((x) => x[0]), ['eth_chainId', 'wallet_switchEthereumChain', 'personal_sign']);
});

test('ensureEvmBaseChain adds Base when the wallet does not know it (4902)', async () => {
  const calls = [];
  await ensureEvmBaseChain({
    async request({ method, params }) {
      calls.push([method, params?.[0]?.chainId]);
      if (method === 'eth_chainId') return '0x1';
      if (method === 'wallet_switchEthereumChain') throw Object.assign(new Error('Unrecognized chain ID'), { code: 4902 });
      return null;
    },
  });
  assert.deepEqual(calls, [
    ['eth_chainId', undefined],
    ['wallet_switchEthereumChain', '0x2105'],
    ['wallet_addEthereumChain', '0x2105'],
  ]);
});

test('ensureEvmBaseChain lets sign-in go on without chain methods (-32601), but not after a rejection', async () => {
  const wallet = (failing, code) => ({
    async request({ method }) {
      if (method === failing) throw Object.assign(new Error('failed'), { code });
      return method === 'eth_chainId' ? '0x1' : null;
    },
  });
  await ensureEvmBaseChain(wallet('eth_chainId', -32601));
  await ensureEvmBaseChain(wallet('wallet_switchEthereumChain', -32601));
  await assert.rejects(ensureEvmBaseChain(wallet('wallet_switchEthereumChain', 4001)), { code: 4001 });
});
