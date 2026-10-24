/** Hex share hash -> string of bits ("0010…"). */
export function hexToBits(hex: string, maxBits = 256): string {
  let out = '';
  for (const c of hex.slice(0, Math.ceil(maxBits / 4))) out += parseInt(c, 16).toString(2).padStart(4, '0');
  return out.slice(0, maxBits);
}

/** Number of leading zero bits — the proof-of-work of a share. */
export function leadingZeroBits(hex: string): number {
  const bits = hexToBits(hex);
  const i = bits.indexOf('1');
  return i === -1 ? bits.length : i;
}

/**
 * The bit string rendered for one share: the last 24 leading zeros, the first 1,
 * then 11 more bits. Long enough to read as "matrix" code, short enough to fly.
 */
export function shareBits(hex: string, zerosShown = 24, tail = 12): string {
  const bits = hexToBits(hex);
  const lz = leadingZeroBits(hex);
  return bits.slice(Math.max(0, lz - zerosShown), lz + tail);
}

export function formatHashrate(ths: number): string {
  if (!ths) return '0 H/s';
  if (ths >= 1e6) return `${(ths / 1e6).toFixed(2)} EH/s`;
  if (ths >= 1e3) return `${(ths / 1e3).toFixed(2)} PH/s`;
  if (ths >= 1) return `${ths.toFixed(ths >= 100 ? 1 : 2)} TH/s`;
  // ASICs in GH/s; CPU miners (RandomX) in MH/s, kH/s or H/s
  const h = ths * 1e12;
  if (h >= 1e9) return `${(h / 1e9).toFixed(h >= 1e11 ? 0 : 1)} GH/s`;
  if (h >= 1e6) return `${(h / 1e6).toFixed(2)} MH/s`;
  if (h >= 1e3) return `${(h / 1e3).toFixed(2)} kH/s`;
  return `${h.toFixed(0)} H/s`;
}

/** chart axis label for a hashrate in TH/s: round numbers, H/s up to PH/s */
export function hashrateAxis(ths: number): string {
  if (ths === 0) return '0';
  const units: [number, string][] = [[1e15, 'PH/s'], [1e12, 'TH/s'], [1e9, 'GH/s'], [1e6, 'MH/s'], [1e3, 'kH/s'], [1, 'H/s']];
  const h = ths * 1e12;
  const [f, u] = units.find(([f]) => h >= f) ?? units[units.length - 1];
  return `${+(h / f).toFixed(2)} ${u}`;
}

export function formatDiff(d: number): string {
  const units = ['', 'K', 'M', 'G', 'T', 'P'];
  let i = 0;
  while (d >= 1000 && i < units.length - 1) {
    d /= 1000;
    i++;
  }
  return `${d >= 100 || i === 0 ? d.toFixed(0) : d.toFixed(1)}${units[i]}`;
}

export function formatAgo(ms?: number, now = Date.now()): string {
  if (!ms) return 'never';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

export function formatBtc(sats: number): string {
  return `${(sats / 1e8).toFixed(3)} BTC`;
}

/**
 * Block colours of the chain strip.
 * Projected blocks: fee colour of the median fee (cool blue → sand), empty part dark grey.
 * Mined blocks: teal → steel blue, empty part dark slate.
 */
export const BLOCK_COLORS = {
  projectedEmpty: '#3a3d46',
  minedEmpty: '#2d3348',
  mined: ['#3a9d96', '#2b5d8c'] as [string, string],
};

const FEE_LEVELS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 125, 150, 175, 200, 250, 300, 350, 400, 500, 600, 700, 800, 900, 1000, 1200, 1400, 1600, 1800, 2000];
const FEE_FROM = [0x4a, 0x90, 0xa4];
const FEE_TO = [0xe0, 0xb3, 0x4a];
const FEE_COLORS = FEE_LEVELS.map((_, i) => {
  const t = i / (FEE_LEVELS.length - 1);
  return FEE_FROM.map((c, k) => Math.round(c + (FEE_TO[k] - c) * t).toString(16).padStart(2, '0')).join('');
});

/** sat/vB → fee colour */
export function feeColor(rate: number): string {
  let i = FEE_LEVELS.findIndex((level) => rate < level);
  i = i === -1 ? FEE_COLORS.length - 1 : Math.max(0, i - 1);
  return '#' + FEE_COLORS[Math.min(i, FEE_COLORS.length - 1)];
}
