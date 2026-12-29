import rawColors from 'dictionary-of-colour-combinations/colors.json';
import type { ThemeTokens } from './themeStore';

export type SanzoPolarity = 'dark-ink' | 'washi-paper';

export type SanzoColourFamily =
  | 'crimson'
  | 'ochre'
  | 'botanical'
  | 'indigo'
  | 'plum'
  | 'sumi';

export interface SanzoSwatch {
  name: string;
  hex: string;
  rgb: [number, number, number];
  lab: [number, number, number];
  chapter: number;
  family: SanzoColourFamily;
}

export interface SanzoCombination {
  id: number;
  swatchCount: 2 | 3 | 4;
  title: string;
  swatches: SanzoSwatch[];
  families: SanzoColourFamily[];
}

export interface SanzoSelection {
  combinationId: number;
  polarity: SanzoPolarity;
  rotationOffset: number;
}

interface RawSanzoColorEntry {
  name: string;
  combinations: number[];
  swatch: number;
  lab: number[];
  rgb: number[];
  hex: string;
}

const CHAPTER_TO_FAMILY: Record<number, SanzoColourFamily> = {
  0: 'crimson',
  1: 'ochre',
  2: 'botanical',
  3: 'indigo',
  4: 'plum',
  5: 'sumi',
};

export const SANZO_FAMILY_LABELS: Array<{ id: SanzoColourFamily | 'all'; label: string }> = [
  { id: 'all', label: 'All Families' },
  { id: 'crimson', label: 'Crimson & Earth' },
  { id: 'ochre', label: 'Ochre & Gold' },
  { id: 'botanical', label: 'Botanical' },
  { id: 'indigo', label: 'Indigo & Teal' },
  { id: 'plum', label: 'Plum & Violet' },
  { id: 'sumi', label: 'Sumi & Paper' },
];

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function normalizeHex(hex: string, fallback = '#0b0f19'): string {
  const c = (hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(c)) {
    return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`.toLowerCase();
  }
  return fallback;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = normalizeHex(hex).slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbTupleToHex([r, g, b]: [number, number, number]): string {
  const h = (v: number) => clampByte(v).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const w = Math.max(0, Math.min(1, weightB));
  const [r1, g1, b1] = hexToRgbTuple(hexA);
  const [r2, g2, b2] = hexToRgbTuple(hexB);
  return rgbTupleToHex([
    r1 * (1 - w) + r2 * w,
    g1 * (1 - w) + g2 * w,
    b1 * (1 - w) + b2 * w,
  ]);
}

function rgbaFromHex(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgbTuple(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function srgbToLinear(c255: number): number {
  const c = c255 / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgbTuple(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function wcagContrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function ensureMinContrast(
  pigmentHex: string,
  surfaceA: string,
  surfaceB: string,
  minRatio: number,
  polarity: SanzoPolarity,
): string {
  const clean = normalizeHex(pigmentHex);
  const worstContrast = (candidate: string) =>
    Math.min(wcagContrastRatio(candidate, surfaceA), wcagContrastRatio(candidate, surfaceB));

  if (worstContrast(clean) >= minRatio) return clean;

  const targetAnchor = polarity === 'dark-ink' ? '#f6f4ee' : '#14151a';
  let best = clean;
  for (let step = 1; step <= 24; step++) {
    const candidate = mixHex(clean, targetAnchor, step / 24);
    best = candidate;
    if (worstContrast(candidate) >= minRatio) return candidate;
  }
  return best;
}

function classifyFamily(chapter: number, lab: number[]): SanzoColourFamily {
  const [, a = 0, b = 0] = lab;
  if (Math.hypot(a, b) < 8) return 'sumi';
  return CHAPTER_TO_FAMILY[chapter] ?? 'sumi';
}

function buildSanzoCombinations(): SanzoCombination[] {
  const entries = rawColors as RawSanzoColorEntry[];
  const byId = new Map<number, SanzoSwatch[]>();

  for (const entry of entries) {
    const family = classifyFamily(entry.swatch, entry.lab);
    const swatch: SanzoSwatch = {
      name: entry.name,
      hex: normalizeHex(entry.hex),
      rgb: [entry.rgb[0] ?? 0, entry.rgb[1] ?? 0, entry.rgb[2] ?? 0],
      lab: [entry.lab[0] ?? 0, entry.lab[1] ?? 0, entry.lab[2] ?? 0],
      chapter: entry.swatch,
      family,
    };
    for (const comboId of entry.combinations) {
      const list = byId.get(comboId);
      if (list) list.push(swatch);
      else byId.set(comboId, [swatch]);
    }
  }

  return Array.from(byId.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([id, swatches]) => ({
      id,
      swatchCount: Math.min(4, Math.max(2, swatches.length)) as 2 | 3 | 4,
      title: swatches.map((s) => s.name).join(' · '),
      swatches,
      families: Array.from(new Set(swatches.map((s) => s.family))),
    }));
}

export const SANZO_WADA_COMBINATIONS: readonly SanzoCombination[] = buildSanzoCombinations();

export function getSanzoCombinationById(id: number): SanzoCombination | undefined {
  return SANZO_WADA_COMBINATIONS.find((c) => c.id === id);
}

/**
 * Synthesises contrast-verified Weft ThemeTokens + 4-strand woven logo colours
 * from any of the 348 Sanzo Wada 2-, 3-, or 4-colour combinations.
 */
export function deriveWeftTokensFromSanzo(
  combo: SanzoCombination,
  polarity: SanzoPolarity = 'dark-ink',
  rotationOffset = 0,
): ThemeTokens {
  const len = combo.swatches.length;
  const shift = ((rotationOffset % len) + len) % len;
  const rotated = combo.swatches.map((_, idx) => combo.swatches[(idx + shift) % len]);

  const anchor = rotated[0].hex;
  const rawPrimary = rotated[1 % len].hex;
  const rawSecondary = len >= 3 ? rotated[2].hex : mixHex(rotated[1].hex, rotated[0].hex, 0.35);

  let bgCanvas: string;
  let bgSurface: string;
  let bgElev: string;
  let bgHover: string;
  let inkPrimary: string;
  let inkSecondary: string;
  let inkMuted: string;
  let borderHairline: string;
  let borderStrong: string;

  if (polarity === 'dark-ink') {
    bgCanvas = mixHex('#0d0e12', anchor, 0.13);
    if (relativeLuminance(bgCanvas) > 0.025) {
      bgCanvas = mixHex('#0b0c10', anchor, 0.08);
    }
    bgSurface = mixHex('#15171d', anchor, 0.14);
    bgElev = mixHex('#1c202a', anchor, 0.16);
    bgHover = mixHex('#242936', anchor, 0.18);
    inkPrimary = ensureMinContrast(mixHex('#f6f4ee', anchor, 0.05), bgCanvas, bgSurface, 11.0, 'dark-ink');
    inkSecondary = ensureMinContrast(mixHex('#d4d2cc', anchor, 0.09), bgCanvas, bgSurface, 7.2, 'dark-ink');
    inkMuted = ensureMinContrast(mixHex('#9ca3af', anchor, 0.12), bgCanvas, bgSurface, 4.8, 'dark-ink');
    borderHairline = rgbaFromHex(ensureMinContrast(mixHex('#3a404f', anchor, 0.25), bgCanvas, bgSurface, 1.8, 'dark-ink'), 0.65);
    borderStrong = ensureMinContrast(mixHex('#4b5264', anchor, 0.28), bgCanvas, bgSurface, 2.4, 'dark-ink');
  } else {
    bgCanvas = mixHex('#f3ede0', anchor, 0.10);
    if (relativeLuminance(bgCanvas) < 0.78) {
      bgCanvas = mixHex('#f6f1e6', anchor, 0.07);
    }
    bgSurface = mixHex('#fbf8f1', anchor, 0.06);
    bgElev = mixHex('#eee7d8', anchor, 0.11);
    bgHover = mixHex('#e5dccb', anchor, 0.13);
    inkPrimary = ensureMinContrast(mixHex('#18191e', anchor, 0.08), bgCanvas, bgSurface, 10.5, 'washi-paper');
    inkSecondary = ensureMinContrast(mixHex('#3f424a', anchor, 0.12), bgCanvas, bgSurface, 6.8, 'washi-paper');
    inkMuted = ensureMinContrast(mixHex('#5a5d66', anchor, 0.15), bgCanvas, bgSurface, 4.8, 'washi-paper');
    borderHairline = rgbaFromHex(ensureMinContrast(mixHex('#b6afa0', anchor, 0.24), bgCanvas, bgSurface, 1.5, 'washi-paper'), 0.75);
    borderStrong = ensureMinContrast(mixHex('#9a9282', anchor, 0.28), bgCanvas, bgSurface, 2.2, 'washi-paper');
  }

  const accentPrimary = ensureMinContrast(rawPrimary, bgCanvas, bgSurface, 4.3, polarity);
  const accentSecondary = ensureMinContrast(rawSecondary, bgCanvas, bgSurface, 4.2, polarity);

  const tonePositive =
    polarity === 'dark-ink'
      ? ensureMinContrast('#34d399', bgCanvas, bgSurface, 4.7, 'dark-ink')
      : ensureMinContrast('#047857', bgCanvas, bgSurface, 4.8, 'washi-paper');
  const toneWarning =
    polarity === 'dark-ink'
      ? ensureMinContrast('#fbbf24', bgCanvas, bgSurface, 4.7, 'dark-ink')
      : ensureMinContrast('#b45309', bgCanvas, bgSurface, 4.6, 'washi-paper');
  const toneDanger =
    polarity === 'dark-ink'
      ? ensureMinContrast('#f43f5e', bgCanvas, bgSurface, 4.7, 'dark-ink')
      : ensureMinContrast('#dc2626', bgCanvas, bgSurface, 4.8, 'washi-paper');

  // Map 2-, 3-, or 4-colour swatches cleanly onto the 4 woven strands of the Weft logo
  const s0 = ensureMinContrast(rotated[0].hex, bgElev, bgSurface, 3.0, polarity);
  const s1 = ensureMinContrast(rotated[1 % len].hex, bgElev, bgSurface, 3.0, polarity);
  const s2 =
    len >= 3
      ? ensureMinContrast(rotated[2].hex, bgElev, bgSurface, 3.0, polarity)
      : s0;
  const s3 =
    len >= 4
      ? ensureMinContrast(rotated[3].hex, bgElev, bgSurface, 3.0, polarity)
      : s1;

  return {
    bgCanvas,
    bgSurface,
    bgElev,
    bgHover,
    inkPrimary,
    inkSecondary,
    inkMuted,
    borderHairline,
    borderStrong,
    accentPrimary,
    accentSecondary,
    accentGlow: rgbaFromHex(accentPrimary, 0.22),
    tonePositive,
    toneWarning,
    toneDanger,
    toneNeutral: inkMuted,
    logoStrand1: s0,
    logoStrand2: s1,
    logoStrand3: s2,
    logoStrand4: s3,
  };
}
