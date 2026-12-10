// Pure helpers for Base USDC deposits, ABI encoding, and withdrawal calculations (#2709).

export const BASE_CHAIN_ID = 8453;
export const BASE_CHAIN_HEX = '0x2105';
export const BASE_USDC_CONTRACT = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
export const DEPOSIT_RAIL_BASE = 'base_usdc';
export const DEPOSIT_RAIL_TRON = 'tron_trc20';
export const TRON_USDT_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
export const TRON_DEFAULT_MIN_CONFIRMATIONS = 19;
export const TRON_DEFAULT_MIN_DEPOSIT_USD = 5;
export const MAX_USDC_UNITS = 1_000_000_000n; // $1,000.000000 (matches backend maxTopUp)
const MAX_UINT256 = (1n << 256n) - 1n;

export function formatUsd(raw, { minDecimals = 2, maxDecimals = 2 } = {}) {
  const n = Number(raw || 0);
  if (!Number.isFinite(n)) return '$0.00';
  return '$' + n.toLocaleString('en-US', {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatUsdAmount(raw) {
  const n = Number(raw || 0);
  if (!Number.isFinite(n)) return '0.00';
  return n.toFixed(6).replace(/(\.\d{2})0+$/, '$1').replace(/\.$/, '');
}

export function usdcToUnits(rawAmount) {
  const s = String(rawAmount ?? '').trim();
  const match = s.match(/^(\d+)(?:\.(\d{1,6}))?$/);
  if (!match) throw new Error('Enter a valid USDC amount (up to 6 decimals).');
  const whole = BigInt(match[1]);
  const frac = BigInt((match[2] || '').padEnd(6, '0'));
  const units = whole * 1_000_000n + frac;
  if (units <= 0n) throw new Error('Amount must be greater than zero.');
  if (units > MAX_USDC_UNITS) throw new Error('Amount exceeds maximum single deposit ($1,000 USDC).');
  return units;
}

// Encodes ERC-20 transfer(address to, uint256 value) calldata for Base USDC.
export function encodeErc20TransferCalldata(toAddress, amountUnits) {
  const addr = String(toAddress || '').trim().replace(/^0x/i, '').toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(addr)) {
    throw new Error('Invalid destination Base address.');
  }
  const units = BigInt(amountUnits);
  if (units <= 0n) {
    throw new Error('Transfer amount must be positive.');
  }
  if (units > MAX_UINT256) {
    throw new Error('Transfer amount overflows uint256.');
  }
  const selector = 'a9059cbb';
  const paddedAddr = addr.padStart(64, '0');
  const paddedAmount = units.toString(16).padStart(64, '0');
  return '0x' + selector + paddedAddr + paddedAmount;
}

export function normalizeWalletError(err) {
  if (!err) return 'Wallet request failed.';
  if (err.code === 4001) return 'Cancelled in wallet.';
  return err.message || 'Wallet request failed.';
}

export function canWithdrawSummary(summary) {
  if (!summary) return false;
  return Boolean(summary.node_provider_eligible || Number(summary.affiliate_available_credits || 0) > 0);
}

export function isTronRailEnabled(balance) {
  if (!balance || typeof balance !== 'object') return false;
  if (Array.isArray(balance.deposit_rails) && balance.deposit_rails.includes(DEPOSIT_RAIL_TRON)) {
    return true;
  }
  return Boolean(balance.tron_trc20?.enabled);
}

export function normalizeTronTxId(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(s) ? s : '';
}

export function getTronDepositMeta(balance, intent = null) {
  const src = intent || balance?.tron_trc20 || {};
  const confRaw = Number(src.min_confirmations ?? balance?.tron_trc20?.min_confirmations);
  const minConfirmations = Number.isFinite(confRaw) && confRaw > 0 ? Math.floor(confRaw) : TRON_DEFAULT_MIN_CONFIRMATIONS;
  const minRaw = Number(src.min_deposit_usdt ?? balance?.tron_trc20?.min_deposit_usdt);
  const minDepositUsd = Number.isFinite(minRaw) && minRaw > 0 ? minRaw : TRON_DEFAULT_MIN_DEPOSIT_USD;
  const contract = String(src.usdt_contract || balance?.tron_trc20?.usdt_contract || TRON_USDT_CONTRACT).trim();
  return { minConfirmations, minDepositUsd, contract };
}

