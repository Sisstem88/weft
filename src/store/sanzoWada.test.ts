import { describe, it, expect } from 'vitest';
import {
  SANZO_WADA_COMBINATIONS,
  getSanzoCombinationById,
  deriveWeftTokensFromSanzo,
} from './sanzoWada';

describe('Sanzo Wada 348-palette engine', () => {
  it('loads all 348 Sanzo Wada combinations across 2-, 3-, and 4-colour palettes', () => {
    expect(SANZO_WADA_COMBINATIONS.length).toBe(348);
    const counts = { 2: 0, 3: 0, 4: 0 };
    for (const c of SANZO_WADA_COMBINATIONS) {
      counts[c.swatchCount]++;
      expect(c.swatches.length).toBeGreaterThanOrEqual(2);
    }
    expect(counts[2]).toBeGreaterThan(0);
    expect(counts[3]).toBeGreaterThan(0);
    expect(counts[4]).toBeGreaterThan(0);
  });

  it('derives complete dark-ink and washi-paper ThemeTokens with 4 logo strands', () => {
    const combo4 = SANZO_WADA_COMBINATIONS.find((c) => c.swatchCount === 4);
    expect(combo4).toBeDefined();

    const dark = deriveWeftTokensFromSanzo(combo4!, 'dark-ink', 0);
    const light = deriveWeftTokensFromSanzo(combo4!, 'washi-paper', 1);

    for (const tokens of [dark, light]) {
      expect(tokens.bgCanvas).toMatch(/^#[0-9a-f]{6}$/i);
      expect(tokens.accentPrimary).toMatch(/^#[0-9a-f]{6}$/i);
      expect(tokens.logoStrand1).toMatch(/^#[0-9a-f]{6}$/i);
      expect(tokens.logoStrand2).toMatch(/^#[0-9a-f]{6}$/i);
      expect(tokens.logoStrand3).toMatch(/^#[0-9a-f]{6}$/i);
      expect(tokens.logoStrand4).toMatch(/^#[0-9a-f]{6}$/i);
    }

    expect(dark.bgCanvas).not.toBe(light.bgCanvas);
  });

  it('looks up combinations by ID cleanly', () => {
    const first = getSanzoCombinationById(1);
    expect(first).toBeDefined();
    expect(first?.id).toBe(1);
    expect(getSanzoCombinationById(9999)).toBeUndefined();
  });
});
