export const VOLATILITY_MARKETS = [
  { symbol: 'R_10', name: 'Volatility 10 Index', short: 'V10', pip: 0.001, color: '#00c786' },
  { symbol: 'R_25', name: 'Volatility 25 Index', short: 'V25', pip: 0.001, color: '#00c5ec' },
  { symbol: 'R_50', name: 'Volatility 50 Index', short: 'V50', pip: 0.0001, color: '#8575ff' },
  { symbol: 'R_75', name: 'Volatility 75 Index', short: 'V75', pip: 0.0001, color: '#f1b200' },
  { symbol: 'R_100', name: 'Volatility 100 Index', short: 'V100', pip: 0.01, color: '#f94047' },
  { symbol: '1HZ10V', name: 'Volatility 10 (1s) Index', short: 'V10 1s', pip: 0.01, color: '#00c786' },
  { symbol: '1HZ25V', name: 'Volatility 25 (1s) Index', short: 'V25 1s', pip: 0.01, color: '#00c5ec' },
  { symbol: '1HZ50V', name: 'Volatility 50 (1s) Index', short: 'V50 1s', pip: 0.01, color: '#8575ff' },
  { symbol: '1HZ75V', name: 'Volatility 75 (1s) Index', short: 'V75 1s', pip: 0.01, color: '#f1b200' },
  { symbol: '1HZ100V', name: 'Volatility 100 (1s) Index', short: 'V100 1s', pip: 0.01, color: '#f94047' },
];

export function marketBySymbol(symbol) {
  return VOLATILITY_MARKETS.find((m) => m.symbol === symbol) || VOLATILITY_MARKETS[4];
}

export function lastDigit(quote, pip = 0.01) {
  const n = Number(quote);
  if (!Number.isFinite(n) || !pip) return 0;
  return Math.abs(Math.round(n / pip)) % 10;
}

export function money(value, currency = 'USD') {
  const n = Number(value);
  if (!Number.isFinite(n)) return `0.00 ${currency}`;
  return `${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

export function usd(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '$0.00';
  return `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function signed(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.00';
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}`;
}

export function pct(value) {
  const n = Number(value);
  return `${(n * 100).toFixed(0)}%`;
}

export function timeAgo(iso) {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return `${Math.max(1, Math.round(diff / 1000))}s ago`;
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export const CONTRACT_OPTIONS = [
  { value: 'CALL', label: 'Rise', family: 'direction' },
  { value: 'PUT', label: 'Fall', family: 'direction' },
  { value: 'DIGITOVER', label: 'Digit Over', family: 'overunder' },
  { value: 'DIGITUNDER', label: 'Digit Under', family: 'overunder' },
  { value: 'DIGITMATCH', label: 'Matches', family: 'match' },
  { value: 'DIGITDIFF', label: 'Differs', family: 'match' },
  { value: 'DIGITEVEN', label: 'Even', family: 'parity' },
  { value: 'DIGITODD', label: 'Odd', family: 'parity' },
];

export const PAYOUTS = {
  CALL: 0.95, PUT: 0.95, RISE: 0.95, FALL: 0.95,
  DIGITOVER: 0.95, DIGITUNDER: 0.95, DIGITEVEN: 0.95, DIGITODD: 0.95,
  DIGITMATCH: 7.5, DIGITDIFF: 0.16, ACCU: 0.05,
};

export const MARKET_MODES = [
  { mode: 'risefall', label: 'Rise / Fall' },
  { mode: 'overunder', label: 'Over / Under' },
  { mode: 'matchesdiffers', label: 'Matches / Differs' },
  { mode: 'evenodd', label: 'Even / Odd' },
  { mode: 'accumulators', label: 'Accumulators' },
];
