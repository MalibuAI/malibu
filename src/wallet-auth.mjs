import { markReferralAttributed, readStoredReferral } from './referral-attribution.mjs';

export const WALLET_AUTH_DOMAIN = 'malibu.tech';
export const WALLET_SESSION_STORAGE_KEY = 'malibu.auth.wallet';
export const API_KEY_STORAGE_KEY = 'malibu.mp.key';
export const BASE_CHAIN_ID = 8453;
export const BASE_CHAIN_HEX = '0x2105';

const BASE_CHAIN_PARAMS = Object.freeze({
  chainId: BASE_CHAIN_HEX,
  chainName: 'Base',
  nativeCurrency: Object.freeze({ name: 'Ether', symbol: 'ETH', decimals: 18 }),
  rpcUrls: Object.freeze(['https://mainnet.base.org']),
  blockExplorerUrls: Object.freeze(['https://basescan.org']),
});

function rpcErrorCode(err) {
  return err?.code ?? err?.cause?.code ?? err?.data?.originalError?.code;
}

function isUnsupportedRpcMethod(err) {
  if (rpcErrorCode(err) === -32601) return true;
  const msg = String(err?.message || err?.cause?.message || '');
  return /method not found|does not exist|not supported|unsupported method/i.test(msg);
}

export function challengeRequiresBaseChain(message, chainId = null) {
  if (Number(chainId) === BASE_CHAIN_ID) return true;
  return /^Chain ID:\s*8453\s*$/im.test(String(message || ''));
}

/** Ensures an EIP-1193 provider is on Base Mainnet (8453 / 0x2105) before EIP-4361 signing. */
export async function ensureEvmBaseChain(provider, { wrap = (p) => p } = {}) {
  if (!provider || typeof provider.request !== 'function') return;
  let chainHex = '';
  try {
    chainHex = await wrap(provider.request({ method: 'eth_chainId' }));
  } catch (err) {
    if (isUnsupportedRpcMethod(err)) return;
    throw err;
  }
  const trimmed = String(chainHex || '').trim();
  if (!/^0x[0-9a-f]+$/i.test(trimmed)) return;
  const parsed = Number.parseInt(trimmed, 16);
  if (!Number.isFinite(parsed) || parsed === BASE_CHAIN_ID) return;
  try {
    await wrap(provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: BASE_CHAIN_HEX }],
    }));
  } catch (err) {
    if (rpcErrorCode(err) === 4902) {
      await wrap(provider.request({
        method: 'wallet_addEthereumChain',
        params: [BASE_CHAIN_PARAMS],
      }));
      return;
    }
    if (isUnsupportedRpcMethod(err)) return;
    throw err;
  }
}

const SUPPORTED_WALLET_META = Object.freeze([
  { id: 'phantom-solana', name: 'Phantom', chain: 'solana', badge: 'Solana' },
  { id: 'phantom-evm', name: 'Phantom EVM', chain: 'evm', badge: 'EVM' },
  { id: 'metamask', name: 'MetaMask', chain: 'evm', badge: 'EVM' },
  { id: 'rabby', name: 'Rabby', chain: 'evm', badge: 'EVM' },
  { id: 'coinbase', name: 'Coinbase Wallet', chain: 'evm', badge: 'EVM' },
]);

export function formatShortAddress(address) {
  const s = String(address || '').trim();
  if (s.length <= 12) return s;
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}

export function utf8ToHex(text) {
  const bytes = new TextEncoder().encode(String(text ?? ''));
  let hex = '0x';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function bytesToBase64(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    throw new Error('Expected Uint8Array');
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function encodeBase58(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return '';
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits = [0];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = '1'.repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) {
    out += BASE58_ALPHABET[digits[i]];
  }
  return out;
}

export function encodeSolanaSignature(result) {
  if (!result) throw new Error('Wallet returned an empty signature');
  const raw = result?.signature ?? result;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) throw new Error('Wallet returned an empty signature');
    return trimmed;
  }
  if (raw instanceof Uint8Array) {
    return bytesToBase64(raw);
  }
  if (raw instanceof ArrayBuffer) {
    return bytesToBase64(new Uint8Array(raw));
  }
  if (ArrayBuffer.isView(raw)) {
    return bytesToBase64(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
  }
  if (Array.isArray(raw)) {
    return bytesToBase64(Uint8Array.from(raw));
  }
  throw new Error('Unsupported Solana signature payload from wallet');
}

export function readWalletAuthSession(storage = globalThis?.localStorage) {
  try {
    const raw = storage?.getItem(WALLET_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const chain = parsed?.chain === 'evm' || parsed?.chain === 'solana' ? parsed.chain : '';
    const address = typeof parsed?.address === 'string' ? parsed.address.trim() : '';
    if (!chain || !address) return null;
    return {
      chain,
      address,
      accountId: typeof parsed?.accountId === 'string' ? parsed.accountId : '',
      walletId: typeof parsed?.walletId === 'string' ? parsed.walletId : '',
      walletName: typeof parsed?.walletName === 'string' ? parsed.walletName : '',
      updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

export function saveWalletAuthSession(session, storage = globalThis?.localStorage) {
  if (!storage || !session?.chain || !session?.address) return false;
  try {
    storage.setItem(WALLET_SESSION_STORAGE_KEY, JSON.stringify({
      chain: session.chain,
      address: session.address,
      accountId: session.accountId || '',
      walletId: session.walletId || '',
      walletName: session.walletName || '',
      updatedAt: session.updatedAt || new Date().toISOString(),
    }));
    return true;
  } catch {
    return false;
  }
}

export function clearWalletAuthSession(storage = globalThis?.localStorage) {
  try {
    storage?.removeItem?.(WALLET_SESSION_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

function classifyEvmProvider(provider, info = null) {
  const rdns = String(info?.rdns || '').toLowerCase();
  const name = String(info?.name || '').toLowerCase();

  if (rdns === 'app.phantom' || provider?.isPhantom || name.includes('phantom')) {
    return 'phantom-evm';
  }
  if (rdns === 'io.rabby' || provider?.isRabby || name.includes('rabby')) {
    return 'rabby';
  }
  if (rdns === 'com.coinbase.wallet' || provider?.isCoinbaseWallet || provider?.isCoinbaseBrowser || name.includes('coinbase')) {
    return 'coinbase';
  }
  if (rdns === 'io.metamask' || rdns === 'io.metamask.flask' || (provider?.isMetaMask && !provider?.isBraveWallet) || name.includes('metamask')) {
    return 'metamask';
  }
  return 'browser-evm';
}

function addEvmCandidate(map, provider, info = null, { announced = false, announcedKeys = null } = {}) {
  if (!provider || typeof provider.request !== 'function') return;
  const baseId = classifyEvmProvider(provider, info);
  const key = baseId === 'browser-evm' && (info?.rdns || info?.uuid)
    ? `browser-evm:${String(info.rdns || info.uuid).toLowerCase()}`
    : baseId;
  const existing = map.get(key);
  if (existing && (announcedKeys?.has(key) || !announced)) return;
  if (announced) announcedKeys?.add(key);
  const canonical = SUPPORTED_WALLET_META.find((m) => m.id === baseId);
  map.set(key, {
    id: key,
    name: canonical?.name || String(info?.name || 'Browser EVM Wallet'),
    chain: 'evm',
    badge: 'EVM',
    installed: true,
    provider,
  });
}

export function buildWalletDiscoveryList({ windowObj = globalThis?.window, eip6963Details = [] } = {}) {
  const byId = new Map();
  const announcedKeys = new Set();

  // 1. Solana wallet detection (Phantom Solana)
  const solanaProvider = windowObj?.phantom?.solana || (windowObj?.solana?.isPhantom ? windowObj.solana : null);
  if (solanaProvider && typeof solanaProvider.connect === 'function' && typeof solanaProvider.signMessage === 'function') {
    byId.set('phantom-solana', {
      id: 'phantom-solana',
      name: 'Phantom',
      chain: 'solana',
      badge: 'Solana',
      installed: true,
      provider: solanaProvider,
    });
  }

  // 2. EIP-6963 announced EVM providers (always win over legacy fallbacks)
  for (const detail of Array.isArray(eip6963Details) ? eip6963Details : []) {
    if (detail?.provider) addEvmCandidate(byId, detail.provider, detail.info || null, { announced: true, announcedKeys });
  }

  // 3. Dedicated extension globals & window.ethereum(.providers) fallback
  if (windowObj?.phantom?.ethereum) {
    addEvmCandidate(byId, windowObj.phantom.ethereum, { rdns: 'app.phantom', name: 'Phantom' });
  }
  if (windowObj?.coinbaseWalletExtension) {
    addEvmCandidate(byId, windowObj.coinbaseWalletExtension, { rdns: 'com.coinbase.wallet', name: 'Coinbase Wallet' });
  }
  const eth = windowObj?.ethereum;
  if (eth) {
    const subProviders = Array.isArray(eth.providers) && eth.providers.length ? eth.providers : [eth];
    for (const p of subProviders) {
      addEvmCandidate(byId, p, null);
    }
  }

  const detected = [];
  const all = [];
  for (const meta of SUPPORTED_WALLET_META) {
    const found = byId.get(meta.id);
    if (found) {
      detected.push(found);
      all.push(found);
    } else {
      all.push({ ...meta, installed: false, provider: null });
    }
  }
  for (const [key, entry] of byId.entries()) {
    if (key === 'browser-evm' || key.startsWith('browser-evm:')) {
      detected.push(entry);
      all.push(entry);
    }
  }

  return {
    detected,
    all,
    solana: detected.filter((w) => w.chain === 'solana'),
    evm: detected.filter((w) => w.chain === 'evm'),
  };
}

export async function discoverWalletProviders({ windowObj = globalThis?.window, eip6963WaitMs = 60 } = {}) {
  const details = [];
  if (windowObj && typeof windowObj.addEventListener === 'function' && typeof windowObj.dispatchEvent === 'function' && eip6963WaitMs > 0) {
    const handler = (event) => {
      if (event?.detail?.provider) details.push(event.detail);
    };
    windowObj.addEventListener('eip6963:announceProvider', handler);
    try {
      const EventCtor = windowObj.CustomEvent || globalThis.CustomEvent || windowObj.Event || globalThis.Event;
      if (EventCtor) windowObj.dispatchEvent(new EventCtor('eip6963:requestProvider'));
      await new Promise((resolve) => setTimeout(resolve, eip6963WaitMs));
    } finally {
      windowObj.removeEventListener?.('eip6963:announceProvider', handler);
    }
  }
  return buildWalletDiscoveryList({ windowObj, eip6963Details: details });
}

export async function connectWalletAccount(walletEntry) {
  if (!walletEntry?.provider) {
    throw new Error(`${walletEntry?.name || 'Wallet'} extension was not detected in this browser.`);
  }
  const { chain, provider } = walletEntry;
  if (chain === 'solana') {
    const res = await provider.connect();
    const pk = res?.publicKey || provider.publicKey;
    let address = '';
    if (pk instanceof Uint8Array) {
      address = encodeBase58(pk);
    } else if (typeof pk?.toBytes === 'function') {
      const b = pk.toBytes();
      address = b instanceof Uint8Array ? encodeBase58(b) : '';
    } else if (typeof pk?.toBase58 === 'function') {
      address = String(pk.toBase58() || '').trim();
    } else if (typeof pk?.toString === 'function') {
      address = String(pk.toString() || '').trim();
    } else {
      address = String(pk || '').trim();
    }
    if (!address || address.startsWith('[object ')) {
      throw new Error('Could not read Solana public key from wallet.');
    }
    return { chain: 'solana', address };
  }
  if (chain === 'evm') {
    const accounts = await provider.request({ method: 'eth_requestAccounts' });
    const raw = Array.isArray(accounts) ? accounts[0] : accounts;
    const address = String(raw || '').trim();
    if (!address) {
      throw new Error('Wallet did not return an EVM account address.');
    }
    return { chain: 'evm', address };
  }
  throw new Error(`Unsupported wallet chain: ${chain}`);
}

export async function signChallengeWithWallet(walletEntry, message, address, { chainId = null } = {}) {
  const { chain, provider } = walletEntry;
  if (chain === 'solana') {
    const bytes = new TextEncoder().encode(message);
    const signed = await provider.signMessage(bytes, 'utf8');
    return encodeSolanaSignature(signed);
  }
  if (chain === 'evm') {
    if (challengeRequiresBaseChain(message, chainId)) {
      await ensureEvmBaseChain(provider);
    }
    const sig = await provider.request({
      method: 'personal_sign',
      params: [utf8ToHex(message), address],
    });
    const out = String(sig || '').trim();
    if (!out) throw new Error('EVM wallet returned an empty signature.');
    return out;
  }
  throw new Error(`Unsupported wallet chain: ${chain}`);
}

async function readApiError(res, fallback) {
  try {
    const body = await res.json();
    const msg = body?.error?.message || body?.message;
    if (msg) return msg;
  } catch {
    // ignore parse failure
  }
  return fallback;
}

export async function signInWithWallet(walletEntry, {
  apiBase = '/api/mp',
  fetchImpl = globalThis.fetch,
  storage = globalThis?.localStorage,
  onSaveKey = null,
  onStatus = null,
} = {}) {
  if (!fetchImpl) throw new Error('fetch is unavailable');

  onStatus?.(`Connecting ${walletEntry.name}…`);
  let connected;
  try {
    connected = await connectWalletAccount(walletEntry);
  } catch (err) {
    if (err?.code === 4001) throw new Error('Wallet connection request rejected.');
    throw err;
  }

  onStatus?.('Requesting sign-in challenge…');
  const chRes = await fetchImpl(`${apiBase}/v1/auth/wallet/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      chain: connected.chain,
      address: connected.address,
      domain: WALLET_AUTH_DOMAIN,
    }),
  });
  if (!chRes.ok) {
    throw new Error(await readApiError(chRes, `Could not create sign-in challenge (${chRes.status}).`));
  }
  const challenge = await chRes.json();
  if (!challenge?.nonce || !challenge?.message) {
    throw new Error('Invalid sign-in challenge response from gateway.');
  }
  if (challenge.domain && challenge.domain !== WALLET_AUTH_DOMAIN) {
    throw new Error(`Unexpected sign-in challenge domain: ${challenge.domain}`);
  }
  if (challenge.chain && challenge.chain !== connected.chain) {
    throw new Error(`Unexpected sign-in challenge chain: ${challenge.chain}`);
  }
  if (challenge.address) {
    const matchesAddress = connected.chain === 'evm'
      ? challenge.address.toLowerCase() === connected.address.toLowerCase()
      : challenge.address === connected.address;
    if (!matchesAddress) {
      throw new Error('Sign-in challenge address does not match connected wallet.');
    }
  }

  onStatus?.(`Approve signature in ${walletEntry.name}…`);
  let signature;
  try {
    signature = await signChallengeWithWallet(
      walletEntry,
      challenge.message,
      challenge.address || connected.address,
      { chainId: challenge.chain_id },
    );
  } catch (err) {
    if (err?.code === 4001) throw new Error('Signature request declined in wallet.');
    throw err;
  }

  const storedRef = readStoredReferral(storage !== globalThis?.localStorage ? { storage, cookieStr: '' } : undefined);
  const verifyPayload = {
    chain: connected.chain,
    address: challenge.address || connected.address,
    nonce: challenge.nonce,
    signature,
    message: challenge.message,
  };
  if (storedRef?.code && !storedRef.attributed) {
    verifyPayload.ref = storedRef.code;
    if (storedRef.firstClickAt) verifyPayload.first_click_at = storedRef.firstClickAt;
  }

  onStatus?.('Verifying wallet signature…');
  const verRes = await fetchImpl(`${apiBase}/v1/auth/wallet/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(verifyPayload),
  });
  if (!verRes.ok) {
    throw new Error(await readApiError(verRes, `Wallet sign-in failed (${verRes.status}).`));
  }
  const verified = await verRes.json();
  if (!verified?.api_key) {
    throw new Error('Gateway response did not include an API key.');
  }

  const saved = typeof onSaveKey === 'function'
    ? onSaveKey(verified.api_key)
    : (() => {
        try {
          storage?.setItem(API_KEY_STORAGE_KEY, verified.api_key);
          return true;
        } catch {
          return false;
        }
      })();
  if (saved === false) {
    throw new Error('Signed in, but this browser blocked saving the API key.');
  }

  saveWalletAuthSession({
    chain: verified.chain || connected.chain,
    address: verified.address || challenge.address || connected.address,
    accountId: verified.account_id || '',
    walletId: walletEntry.id,
    walletName: walletEntry.name,
  }, storage);

  if (verifyPayload.ref && verified.referral_attributed !== false) {
    markReferralAttributed(storage !== globalThis?.localStorage ? { storage } : undefined);
  }

  return { ...verified, wallet: walletEntry };
}

const mountRenderSeq = new WeakMap();

export async function mountWalletSignInButtons({
  container,
  buttonClass = 'wallet-btn',
  badgeClass = 'wallet-btn-badge',
  detectedClass = 'detected',
  notDetectedMessage = (w) => `${w.name} wasn't detected in this browser. Unlock/install the extension or sign in with GitHub.`,
  discover = discoverWalletProviders,
  signIn = signInWithWallet,
  onSaveKey = null,
  onStatus = null,
  onError = null,
  onSignedIn = null,
} = {}) {
  if (!container) return;
  const nextSeq = (mountRenderSeq.get(container) || 0) + 1;
  mountRenderSeq.set(container, nextSeq);

  const { detected, all } = await discover({ eip6963WaitMs: 60 });
  if (mountRenderSeq.get(container) !== nextSeq) return;

  const list = detected.length ? detected : all;
  container.innerHTML = '';
  for (const w of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `${buttonClass}${w.installed ? ` ${detectedClass}` : ''}`;
    btn.dataset.walletId = w.id;
    const nameSpan = document.createElement('span');
    nameSpan.textContent = w.name;
    const badgeSpan = document.createElement('span');
    badgeSpan.className = badgeClass;
    badgeSpan.textContent = w.badge;
    btn.appendChild(nameSpan);
    btn.appendChild(badgeSpan);
    btn.addEventListener('click', async () => {
      onStatus?.('');
      const allBtns = [...container.querySelectorAll('button')];
      allBtns.forEach((b) => { b.disabled = true; });
      try {
        const fresh = await discover({ eip6963WaitMs: 60 });
        const target = fresh.detected.find((d) => d.id === w.id) || (w.installed ? w : null);
        if (!target) {
          const msg = notDetectedMessage(w);
          if (onError) onError(msg);
          else onStatus?.(msg, true);
          return;
        }
        const res = await signIn(target, {
          onSaveKey,
          onStatus: (m) => onStatus?.(m, false),
        });
        onStatus?.('');
        await onSignedIn?.(res);
      } catch (err) {
        const msg = err?.message || 'Wallet sign-in failed.';
        if (onError) onError(msg);
        else onStatus?.(msg, true);
      } finally {
        allBtns.forEach((b) => { b.disabled = false; });
      }
    });
    container.appendChild(btn);
  }
}

export async function findEvmProviderForWallet(walletSession, windowObj = globalThis?.window) {
  const { evm } = await discoverWalletProviders({ windowObj, eip6963WaitMs: 30 });
  if (walletSession?.walletId) {
    const exact = evm.find((w) => w.id === walletSession.walletId);
    if (exact?.provider) return exact.provider;
    if (walletSession?.chain === 'evm') return null;
  }
  return evm[0]?.provider || windowObj?.ethereum || null;
}
