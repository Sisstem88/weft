import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  deriveWeftTokensFromSanzo,
  getSanzoCombinationById,
  type SanzoPolarity,
  type SanzoSelection,
} from './sanzoWada';

export interface ThemeTokens {
  bgCanvas: string;
  bgSurface: string;
  bgElev: string;
  bgHover: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  borderHairline: string;
  borderStrong: string;
  accentPrimary: string;
  accentSecondary: string;
  accentGlow: string;
  tonePositive: string;
  toneWarning: string;
  toneDanger: string;
  toneNeutral: string;
  logoStrand1?: string;
  logoStrand2?: string;
  logoStrand3?: string;
  logoStrand4?: string;
}

export type ThemeCategory = 'Sisstem88' | 'Editorial' | 'Sanzo Wada' | 'Accessibility';

export interface ThemePreset {
  id: string;
  name: string;
  category: ThemeCategory;
  description: string;
  isColourblindSafe?: boolean;
  tokens: ThemeTokens;
}

export const BUILTIN_THEMES: ThemePreset[] = [
  {
    id: 'sisstem88-dark',
    name: 'Sisstem88 Dark',
    category: 'Sisstem88',
    description: 'Default high-contrast obsidian slate matching Parallax, Loom, and Meridian.',
    tokens: {
      bgCanvas: '#0b0f19',
      bgSurface: '#111827',
      bgElev: '#172033',
      bgHover: '#1f2937',
      inkPrimary: '#f8fafc',
      inkSecondary: '#cbd5e1',
      inkMuted: '#94a3b8',
      borderHairline: 'rgba(55, 65, 81, 0.65)',
      borderStrong: 'rgba(75, 85, 99, 0.9)',
      accentPrimary: '#38bdf8',
      accentSecondary: '#818cf8',
      accentGlow: 'rgba(56, 189, 248, 0.22)',
      tonePositive: '#34d399',
      toneWarning: '#fbbf24',
      toneDanger: '#f87171',
      toneNeutral: '#94a3b8',
    },
  },
  {
    id: 'sisstem88-monochrome',
    name: 'Sisstem88 Monochrome',
    category: 'Sisstem88',
    description: 'Architectural obsidian monochrome with pure silver and graphite hierarchy matching the Sisstem88 suite.',
    tokens: {
      bgCanvas: '#0F1115',
      bgSurface: '#15181E',
      bgElev: '#1D2129',
      bgHover: '#262B35',
      inkPrimary: '#F3F4F6',
      inkSecondary: '#CBD5E1',
      inkMuted: '#94A3B8',
      borderHairline: 'rgba(51, 58, 71, 0.72)',
      borderStrong: 'rgba(90, 99, 115, 0.9)',
      accentPrimary: '#E5E7EB',
      accentSecondary: '#9CA3AF',
      accentGlow: 'rgba(229, 231, 235, 0.16)',
      tonePositive: '#E5E7EB',
      toneWarning: '#B4B9C1',
      toneDanger: '#9CA3AF',
      toneNeutral: '#6B7280',
      logoStrand1: '#F5F6F7',
      logoStrand2: '#969BA3',
      logoStrand3: '#E5E7EB',
      logoStrand4: '#6E7278',
    },
  },
  {
    id: 'editorial-paper',
    name: 'Editorial Paper',
    category: 'Editorial',
    description: 'Warm archival paper canvas with crisp ink and 1px hairline dividers.',
    tokens: {
      bgCanvas: '#F8F7F4',
      bgSurface: '#FFFFFF',
      bgElev: '#F1EFEA',
      bgHover: '#EAE7E0',
      inkPrimary: '#141413',
      inkSecondary: '#484742',
      inkMuted: '#6E6D68',
      borderHairline: '#E5E3DD',
      borderStrong: '#CCC9C0',
      accentPrimary: '#2D5A47',
      accentSecondary: '#C26B46',
      accentGlow: 'rgba(45, 90, 71, 0.2)',
      tonePositive: '#2E6F4E',
      toneWarning: '#B86F1A',
      toneDanger: '#B9382C',
      toneNeutral: '#6E6D68',
    },
  },
  {
    id: 'editorial-obsidian',
    name: 'Editorial Dark / Obsidian',
    category: 'Editorial',
    description: 'Matte obsidian charcoal paper with warm alabaster ink and low glare.',
    tokens: {
      bgCanvas: '#121211',
      bgSurface: '#1C1C1A',
      bgElev: '#242421',
      bgHover: '#2C2C28',
      inkPrimary: '#F2F0EA',
      inkSecondary: '#C2BFB6',
      inkMuted: '#8D8B82',
      borderHairline: '#2D2C28',
      borderStrong: '#43413B',
      accentPrimary: '#86B89A',
      accentSecondary: '#E09A74',
      accentGlow: 'rgba(134, 184, 154, 0.22)',
      tonePositive: '#68C18D',
      toneWarning: '#E5AA52',
      toneDanger: '#E26D60',
      toneNeutral: '#8D8B82',
    },
  },
  {
    id: 'wada-148',
    name: 'Wada 148 — Veronese & Coral',
    category: 'Sanzo Wada',
    description: 'Dictionary of Color Combinations No. 148: warm vellum, Veronese green, and coral.',
    tokens: {
      bgCanvas: '#F6F1E7',
      bgSurface: '#FFFDF8',
      bgElev: '#EDE5D7',
      bgHover: '#E5DCCB',
      inkPrimary: '#232724',
      inkSecondary: '#4B504B',
      inkMuted: '#787A72',
      borderHairline: '#E0D6C5',
      borderStrong: '#C5B8A3',
      accentPrimary: '#36755D',
      accentSecondary: '#D86C5C',
      accentGlow: 'rgba(54, 117, 93, 0.2)',
      tonePositive: '#36755D',
      toneWarning: '#C88D32',
      toneDanger: '#C94B3E',
      toneNeutral: '#787A72',
    },
  },
  {
    id: 'wada-212',
    name: 'Wada 212 — Indigo & Ochre',
    category: 'Sanzo Wada',
    description: 'Dictionary of Color Combinations No. 212: mineral cream, deep indigo, and ochre.',
    tokens: {
      bgCanvas: '#F4F2EC',
      bgSurface: '#FCFBFA',
      bgElev: '#E9E6DC',
      bgHover: '#DFDBD0',
      inkPrimary: '#1A2332',
      inkSecondary: '#414D61',
      inkMuted: '#6E7785',
      borderHairline: '#DCD8CE',
      borderStrong: '#BEB9AC',
      accentPrimary: '#234B7A',
      accentSecondary: '#C88B2E',
      accentGlow: 'rgba(35, 75, 122, 0.2)',
      tonePositive: '#2F7062',
      toneWarning: '#C88B2E',
      toneDanger: '#B2473E',
      toneNeutral: '#6E7785',
    },
  },
  {
    id: 'wada-305',
    name: 'Wada 305 — Moss & Terracotta',
    category: 'Sanzo Wada',
    description: 'Dictionary of Color Combinations No. 305: stone ivory, olive moss, and terracotta.',
    tokens: {
      bgCanvas: '#F3F1EA',
      bgSurface: '#FDFCF9',
      bgElev: '#E9E5DA',
      bgHover: '#E0DBCE',
      inkPrimary: '#25241E',
      inkSecondary: '#514F43',
      inkMuted: '#7B7768',
      borderHairline: '#DDD8CB',
      borderStrong: '#C2BBA9',
      accentPrimary: '#5D6E3E',
      accentSecondary: '#B8563B',
      accentGlow: 'rgba(93, 110, 62, 0.2)',
      tonePositive: '#5D6E3E',
      toneWarning: '#C5822D',
      toneDanger: '#B8563B',
      toneNeutral: '#7B7768',
    },
  },
  {
    id: 'a11y-deuteranopia',
    name: 'Deuteranopia Safe',
    category: 'Accessibility',
    description: 'Red-green colourblind-safe Okabe-Ito palette with geometric status markers.',
    isColourblindSafe: true,
    tokens: {
      bgCanvas: '#F7F8FA',
      bgSurface: '#FFFFFF',
      bgElev: '#ECEFF4',
      bgHover: '#E2E6EE',
      inkPrimary: '#11161D',
      inkSecondary: '#3C4654',
      inkMuted: '#616C7D',
      borderHairline: '#D8DEE8',
      borderStrong: '#AEB8C8',
      accentPrimary: '#0072B2',
      accentSecondary: '#E69F00',
      accentGlow: 'rgba(0, 114, 178, 0.2)',
      tonePositive: '#0072B2',
      toneWarning: '#E69F00',
      toneDanger: '#D55E00',
      toneNeutral: '#5A6577',
    },
  },
  {
    id: 'a11y-protanopia',
    name: 'Protanopia Safe',
    category: 'Accessibility',
    description: 'Protan-safe sky-blue, saffron, and cobalt palette with geometric markers.',
    isColourblindSafe: true,
    tokens: {
      bgCanvas: '#F6F7FA',
      bgSurface: '#FFFFFF',
      bgElev: '#EBEFF6',
      bgHover: '#DFE5F0',
      inkPrimary: '#10151E',
      inkSecondary: '#384354',
      inkMuted: '#5D687A',
      borderHairline: '#D5DCE8',
      borderStrong: '#ABB6C8',
      accentPrimary: '#005AB5',
      accentSecondary: '#DC7D00',
      accentGlow: 'rgba(0, 90, 181, 0.2)',
      tonePositive: '#0072B2',
      toneWarning: '#DC7D00',
      toneDanger: '#CC3311',
      toneNeutral: '#5D687A',
    },
  },
  {
    id: 'a11y-tritanopia',
    name: 'Tritanopia Safe',
    category: 'Accessibility',
    description: 'Blue-yellow colourblind-safe teal and crimson palette with geometric markers.',
    isColourblindSafe: true,
    tokens: {
      bgCanvas: '#F8F7F6',
      bgSurface: '#FFFFFF',
      bgElev: '#EFECEB',
      bgHover: '#E5E0DF',
      inkPrimary: '#151314',
      inkSecondary: '#463F41',
      inkMuted: '#6F6669',
      borderHairline: '#DFD9DA',
      borderStrong: '#BFB5B7',
      accentPrimary: '#00796B',
      accentSecondary: '#C2185B',
      accentGlow: 'rgba(0, 121, 107, 0.2)',
      tonePositive: '#00796B',
      toneWarning: '#8E24AA',
      toneDanger: '#C62828',
      toneNeutral: '#6F6669',
    },
  },
  {
    id: 'a11y-high-contrast',
    name: 'High Contrast',
    category: 'Accessibility',
    description: 'Maximum AAA contrast, crisp hairlines, and mandatory geometric markers.',
    isColourblindSafe: true,
    tokens: {
      bgCanvas: '#FFFFFF',
      bgSurface: '#FFFFFF',
      bgElev: '#F0F0F0',
      bgHover: '#E2E2E2',
      inkPrimary: '#000000',
      inkSecondary: '#1F1F1F',
      inkMuted: '#424242',
      borderHairline: '#1F1F1F',
      borderStrong: '#000000',
      accentPrimary: '#0038A8',
      accentSecondary: '#A83200',
      accentGlow: 'rgba(0, 56, 168, 0.2)',
      tonePositive: '#005A32',
      toneWarning: '#8C4D00',
      toneDanger: '#B00020',
      toneNeutral: '#1F1F1F',
    },
  },
];

export interface PersistedThemeState {
  activePresetId: string;
  customTokens: Partial<ThemeTokens>;
  alwaysShowMarkers: boolean;
  sanzo?: SanzoSelection | null;
}

const STORAGE_KEY = 'weft.theme.v2';

const DEFAULT_STATE: PersistedThemeState = {
  activePresetId: 'sisstem88-dark',
  customTokens: {},
  alwaysShowMarkers: false,
  sanzo: null,
};

function loadThemeState(): PersistedThemeState {
  try {
    const queryTheme = new URLSearchParams(window.location.search).get('theme');
    if (queryTheme && BUILTIN_THEMES.some((t) => t.id === queryTheme)) {
      return {
        activePresetId: queryTheme,
        customTokens: {},
        alwaysShowMarkers: false,
        sanzo: null,
      };
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedThemeState>;
    const validSanzo =
      parsed.sanzo &&
      typeof parsed.sanzo === 'object' &&
      typeof parsed.sanzo.combinationId === 'number' &&
      getSanzoCombinationById(parsed.sanzo.combinationId)
        ? {
            combinationId: parsed.sanzo.combinationId,
            polarity: (parsed.sanzo.polarity === 'washi-paper'
              ? 'washi-paper'
              : 'dark-ink') as SanzoPolarity,
            rotationOffset: Number(parsed.sanzo.rotationOffset) || 0,
          }
        : null;
    return {
      activePresetId:
        typeof parsed.activePresetId === 'string' &&
        BUILTIN_THEMES.some((t) => t.id === parsed.activePresetId)
          ? parsed.activePresetId
          : DEFAULT_STATE.activePresetId,
      customTokens:
        parsed.customTokens && typeof parsed.customTokens === 'object' ? parsed.customTokens : {},
      alwaysShowMarkers: Boolean(parsed.alwaysShowMarkers),
      sanzo: validSanzo,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function applyTokensToRoot(tokens: ThemeTokens): void {
  const root = document.documentElement;
  root.style.setProperty('--bg-canvas', tokens.bgCanvas);
  root.style.setProperty('--bg-surface', tokens.bgSurface);
  root.style.setProperty('--bg-elev', tokens.bgElev);
  root.style.setProperty('--bg-hover', tokens.bgHover);
  root.style.setProperty('--ink-primary', tokens.inkPrimary);
  root.style.setProperty('--ink-secondary', tokens.inkSecondary);
  root.style.setProperty('--ink-muted', tokens.inkMuted);
  root.style.setProperty('--border-hairline', tokens.borderHairline);
  root.style.setProperty('--border-strong', tokens.borderStrong);
  root.style.setProperty('--accent-primary', tokens.accentPrimary);
  root.style.setProperty('--accent-secondary', tokens.accentSecondary);
  root.style.setProperty('--accent-glow', tokens.accentGlow);
  root.style.setProperty('--tone-positive', tokens.tonePositive);
  root.style.setProperty('--tone-warning', tokens.toneWarning);
  root.style.setProperty('--tone-danger', tokens.toneDanger);
  root.style.setProperty('--tone-neutral', tokens.toneNeutral);
  root.style.setProperty('--logo-strand-1', tokens.logoStrand1 ?? tokens.accentPrimary);
  root.style.setProperty('--logo-strand-2', tokens.logoStrand2 ?? tokens.accentSecondary);
  root.style.setProperty('--logo-strand-3', tokens.logoStrand3 ?? tokens.tonePositive);
  root.style.setProperty('--logo-strand-4', tokens.logoStrand4 ?? tokens.toneWarning);
}

interface ThemeContextValue {
  activePreset: ThemePreset;
  activeSanzo: SanzoSelection | null;
  activeThemeLabel: string;
  tokens: ThemeTokens;
  alwaysShowMarkers: boolean;
  effectiveShowMarkers: boolean;
  hasCustomOverrides: boolean;
  selectPreset: (presetId: string) => void;
  applySanzoCombination: (
    combinationId: number,
    polarity?: SanzoPolarity,
    rotationOffset?: number,
  ) => void;
  rotateSanzoSwatches: () => void;
  updateToken: (key: keyof ThemeTokens, value: string) => void;
  resetCustomTokens: () => void;
  setAlwaysShowMarkers: (show: boolean) => void;
  exportThemeJson: () => string;
  importThemeJson: (raw: string) => { ok: boolean; error?: string };
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<PersistedThemeState>(loadThemeState);

  const activePreset =
    BUILTIN_THEMES.find((p) => p.id === state.activePresetId) ?? BUILTIN_THEMES[0];

  const activeSanzo = state.sanzo ?? null;
  const activeSanzoCombo = activeSanzo ? getSanzoCombinationById(activeSanzo.combinationId) : undefined;

  const baseTokens: ThemeTokens = activeSanzoCombo && activeSanzo
    ? deriveWeftTokensFromSanzo(activeSanzoCombo, activeSanzo.polarity, activeSanzo.rotationOffset)
    : activePreset.tokens;

  const resolvedTokens: ThemeTokens = {
    ...baseTokens,
    ...state.customTokens,
  };

  const activeThemeLabel = activeSanzoCombo && activeSanzo
    ? `Sanzo Wada #${activeSanzoCombo.id} (${activeSanzo.polarity === 'washi-paper' ? 'Washi Paper' : 'Dark Ink'})`
    : activePreset.name;

  const effectiveShowMarkers = Boolean(
    (!activeSanzo && activePreset.isColourblindSafe) || state.alwaysShowMarkers,
  );
  const hasCustomOverrides = Object.keys(state.customTokens).length > 0;

  useEffect(() => {
    applyTokensToRoot(resolvedTokens);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota issues
    }
  }, [state, resolvedTokens]);

  const selectPreset = (presetId: string) => {
    const found = BUILTIN_THEMES.find((p) => p.id === presetId);
    if (!found) return;
    setState((prev) => ({
      activePresetId: found.id,
      customTokens: {},
      alwaysShowMarkers: found.isColourblindSafe ? true : prev.alwaysShowMarkers,
      sanzo: null,
    }));
  };

  const applySanzoCombination = (
    combinationId: number,
    polarity?: SanzoPolarity,
    rotationOffset?: number,
  ) => {
    const combo = getSanzoCombinationById(combinationId);
    if (!combo) return;
    setState((prev) => ({
      ...prev,
      customTokens: {},
      sanzo: {
        combinationId: combo.id,
        polarity: polarity ?? prev.sanzo?.polarity ?? 'dark-ink',
        rotationOffset:
          rotationOffset !== undefined
            ? rotationOffset
            : prev.sanzo?.combinationId === combo.id
              ? prev.sanzo.rotationOffset
              : 0,
      },
    }));
  };

  const rotateSanzoSwatches = () => {
    setState((prev) => {
      if (!prev.sanzo) return prev;
      const combo = getSanzoCombinationById(prev.sanzo.combinationId);
      if (!combo) return prev;
      return {
        ...prev,
        customTokens: {},
        sanzo: {
          ...prev.sanzo,
          rotationOffset: (prev.sanzo.rotationOffset + 1) % combo.swatches.length,
        },
      };
    });
  };

  const updateToken = (key: keyof ThemeTokens, value: string) => {
    setState((prev) => ({
      ...prev,
      customTokens: {
        ...prev.customTokens,
        [key]: value,
      },
    }));
  };

  const resetCustomTokens = () => {
    setState((prev) => ({
      ...prev,
      customTokens: {},
    }));
  };

  const setAlwaysShowMarkers = (show: boolean) => {
    setState((prev) => ({
      ...prev,
      alwaysShowMarkers: show,
    }));
  };

  const exportThemeJson = () => {
    return JSON.stringify(
      {
        schema: 'weft-theme-v2',
        presetId: state.activePresetId,
        alwaysShowMarkers: state.alwaysShowMarkers,
        tokens: resolvedTokens,
      },
      null,
      2,
    );
  };

  const importThemeJson = (raw: string): { ok: boolean; error?: string } => {
    try {
      const parsed = JSON.parse(raw) as {
        presetId?: string;
        alwaysShowMarkers?: boolean;
        tokens?: Partial<ThemeTokens>;
      };
      if (!parsed || typeof parsed !== 'object' || !parsed.tokens || typeof parsed.tokens !== 'object') {
        return { ok: false, error: 'Theme JSON must include a valid "tokens" object.' };
      }
      const presetId =
        typeof parsed.presetId === 'string' &&
        BUILTIN_THEMES.some((t) => t.id === parsed.presetId)
          ? parsed.presetId
          : 'sisstem88-dark';
      const baseTokens =
        BUILTIN_THEMES.find((t) => t.id === presetId)?.tokens ?? BUILTIN_THEMES[0].tokens;
      const cleanedCustom: Partial<ThemeTokens> = {};
      (Object.keys(baseTokens) as Array<keyof ThemeTokens>).forEach((k) => {
        const val = parsed.tokens?.[k];
        if (
          typeof val === 'string' &&
          (/^(#[0-9a-fA-F]{3,8}|rgba?\([^)]+\))$/.test(val.trim()))
        ) {
          if (val.trim().toLowerCase() !== (baseTokens[k] ?? '').toLowerCase()) {
            cleanedCustom[k] = val.trim();
          }
        }
      });
      setState({
        activePresetId: presetId,
        customTokens: cleanedCustom,
        alwaysShowMarkers: Boolean(parsed.alwaysShowMarkers),
      });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid JSON payload.',
      };
    }
  };

  return React.createElement(
    ThemeContext.Provider,
    {
      value: {
        activePreset,
        activeSanzo,
        activeThemeLabel,
        tokens: resolvedTokens,
        alwaysShowMarkers: state.alwaysShowMarkers,
        effectiveShowMarkers,
        hasCustomOverrides,
        selectPreset,
        applySanzoCombination,
        rotateSanzoSwatches,
        updateToken,
        resetCustomTokens,
        setAlwaysShowMarkers,
        exportThemeJson,
        importThemeJson,
      },
    },
    children,
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
