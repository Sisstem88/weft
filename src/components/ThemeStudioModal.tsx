import React, { useMemo, useState, useRef } from 'react';
import { X, Download, Upload, RotateCcw, Check, Eye, Search, RefreshCw } from 'lucide-react';
import { BUILTIN_THEMES, useTheme, type ThemeTokens } from '../store/themeStore';
import {
  SANZO_FAMILY_LABELS,
  SANZO_WADA_COMBINATIONS,
  type SanzoColourFamily,
  type SanzoPolarity,
} from '../store/sanzoWada';
import { downloadTextFile } from '../lib/format';
import { StatusBadge } from './StatusBadge';
import { WeftLogo } from './WeftLogo';

interface ThemeStudioModalProps {
  open: boolean;
  onClose: () => void;
}

const TOKEN_FIELDS: Array<{ key: keyof ThemeTokens; label: string; fallbackHex: string }> = [
  { key: 'bgCanvas', label: 'Canvas Background', fallbackHex: '#0b0f19' },
  { key: 'bgSurface', label: 'Surface Card', fallbackHex: '#111827' },
  { key: 'bgElev', label: 'Elevated Surface', fallbackHex: '#172033' },
  { key: 'bgHover', label: 'Hover Fill', fallbackHex: '#1f2937' },
  { key: 'inkPrimary', label: 'Primary Ink', fallbackHex: '#f8fafc' },
  { key: 'inkSecondary', label: 'Secondary Ink', fallbackHex: '#cbd5e1' },
  { key: 'inkMuted', label: 'Muted Ink', fallbackHex: '#94a3b8' },
  { key: 'borderHairline', label: 'Hairline Divider', fallbackHex: '#374151' },
  { key: 'borderStrong', label: 'Strong Divider', fallbackHex: '#4b5563' },
  { key: 'accentPrimary', label: 'Primary Accent', fallbackHex: '#38bdf8' },
  { key: 'accentSecondary', label: 'Secondary Accent', fallbackHex: '#818cf8' },
  { key: 'tonePositive', label: 'Positive Tone', fallbackHex: '#34d399' },
  { key: 'toneWarning', label: 'Warning Tone', fallbackHex: '#fbbf24' },
  { key: 'toneDanger', label: 'Danger Tone', fallbackHex: '#f87171' },
];

function toPickerHex(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  return fallback;
}

export const ThemeStudioModal: React.FC<ThemeStudioModalProps> = ({ open, onClose }) => {
  const {
    activePreset,
    activeSanzo,
    activeThemeLabel,
    tokens,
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
  } = useTheme();

  const [tab, setTab] = useState<'sanzo' | 'presets' | 'customise' | 'json'>('sanzo');
  const [sanzoPolarity, setSanzoPolarity] = useState<SanzoPolarity>(
    activeSanzo?.polarity ?? 'dark-ink',
  );
  const [sanzoSearch, setSanzoSearch] = useState('');
  const [sanzoCountFilter, setSanzoCountFilter] = useState<'all' | 2 | 3 | 4>('all');
  const [sanzoFamilyFilter, setSanzoFamilyFilter] = useState<SanzoColourFamily | 'all'>('all');
  const [jsonInput, setJsonInput] = useState('');
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredSanzo = useMemo(() => {
    const q = sanzoSearch.trim().toLowerCase().replace(/^#/, '');
    return SANZO_WADA_COMBINATIONS.filter((combo) => {
      if (sanzoCountFilter !== 'all' && combo.swatchCount !== sanzoCountFilter) return false;
      if (sanzoFamilyFilter !== 'all' && !combo.families.includes(sanzoFamilyFilter)) return false;
      if (!q) return true;
      return (
        String(combo.id) === q ||
        `#${combo.id}`.includes(q) ||
        combo.title.toLowerCase().includes(q)
      );
    });
  }, [sanzoSearch, sanzoCountFilter, sanzoFamilyFilter]);

  if (!open) return null;

  const handleSelectPolarity = (nextPolarity: SanzoPolarity) => {
    setSanzoPolarity(nextPolarity);
    if (activeSanzo) {
      applySanzoCombination(activeSanzo.combinationId, nextPolarity, activeSanzo.rotationOffset);
    }
  };

  const categories = ['Sisstem88', 'Editorial', 'Sanzo Wada', 'Accessibility'] as const;

  const handleExportDownload = () => {
    downloadTextFile(`weft-theme-${activePreset.id}.json`, exportThemeJson(), 'application/json');
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(exportThemeJson());
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      setJsonInput(exportThemeJson());
    }
  };

  const handleApplyJson = () => {
    if (!jsonInput.trim()) return;
    const res = importThemeJson(jsonInput);
    if (res.ok) {
      setImportFeedback({ ok: true, msg: 'Theme JSON applied and saved.' });
      setJsonInput('');
    } else {
      setImportFeedback({ ok: false, msg: res.error ?? 'Import failed.' });
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = importThemeJson(text);
    setImportFeedback(
      res.ok
        ? { ok: true, msg: `Loaded theme from ${file.name}.` }
        : { ok: false, msg: res.error ?? 'Invalid theme file.' },
    );
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="theme-studio-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl h-[680px] max-h-[88vh] bg-surface border border-hairline-strong rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-hairline flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <WeftLogo className="w-7 h-7 shrink-0" />
            <h2 id="theme-studio-title" className="font-display text-[15px] font-semibold text-ink">
              Theme Studio
            </h2>
            <span className="font-mono text-[11px] text-ink-muted truncate">
              {activeThemeLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded border border-hairline bg-canvas hover:bg-hover flex items-center justify-center text-ink-muted hover:text-ink"
            aria-label="Close Theme Studio"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Compact Live Mini-Preview + Geometric Marker Toggle */}
        <div className="px-4 py-2.5 border-b border-hairline bg-canvas/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <StatusBadge label="Calibrated" tone="positive" marker="circle" compact />
            <StatusBadge label="Pending" tone="warning" marker="triangle" compact />
            <StatusBadge label="Overdue" tone="danger" marker="cross" compact />
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer text-[12px] text-ink-secondary">
            <Eye className="w-3.5 h-3.5 text-accent" />
            <input
              type="checkbox"
              checked={effectiveShowMarkers}
              disabled={Boolean(activePreset.isColourblindSafe)}
              onChange={(e) => setAlwaysShowMarkers(e.target.checked)}
              className="accent-[var(--accent-primary)]"
            />
            <span>
              {activePreset.isColourblindSafe
                ? 'Geometric markers locked on'
                : 'Always show geometric markers'}
            </span>
          </label>
        </div>

        {/* 4 Clean Tabs */}
        <div className="px-4 py-2 border-b border-hairline bg-surface flex items-center gap-1 shrink-0">
          {(
            [
              ['sanzo', 'Sanzo Wada (348)'],
              ['presets', 'Presets'],
              ['customise', 'Customise'],
              ['json', 'JSON'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`h-7 px-3 rounded text-[12px] font-medium transition-colors ${
                tab === id
                  ? 'bg-elev text-ink border border-hairline-strong'
                  : 'text-ink-muted hover:text-ink border border-transparent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Bounded Tab Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          {tab === 'sanzo' && (
            <div className="space-y-3">
              {/* Top Row: Polarity + Rotate Swatches */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[12px] text-ink-secondary">
                  Select any 2-, 3-, or 4-colour Sanzo Wada palette — the Weft logo strands adapt automatically.
                </div>
                <div className="flex items-center gap-2">
                  {activeSanzo && (
                    <button
                      type="button"
                      onClick={rotateSanzoSwatches}
                      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded border border-hairline bg-elev hover:bg-hover text-[11.5px] text-ink"
                      title="Rotate which swatch colours each accent and logo strand"
                    >
                      <RefreshCw className="w-3 h-3 text-accent" />
                      <span>Rotate Swatches</span>
                    </button>
                  )}
                  <div className="inline-flex items-center p-0.5 rounded-md border border-hairline bg-canvas">
                    <button
                      type="button"
                      onClick={() => handleSelectPolarity('dark-ink')}
                      className={`h-6 px-2.5 rounded text-[11.5px] font-medium transition-colors ${
                        sanzoPolarity === 'dark-ink'
                          ? 'bg-elev text-ink border border-hairline-strong'
                          : 'text-ink-muted hover:text-ink border border-transparent'
                      }`}
                    >
                      Dark Ink
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectPolarity('washi-paper')}
                      className={`h-6 px-2.5 rounded text-[11.5px] font-medium transition-colors ${
                        sanzoPolarity === 'washi-paper'
                          ? 'bg-elev text-ink border border-hairline-strong'
                          : 'text-ink-muted hover:text-ink border border-transparent'
                      }`}
                    >
                      Washi Paper
                    </button>
                  </div>
                </div>
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={sanzoSearch}
                  onChange={(e) => setSanzoSearch(e.target.value)}
                  placeholder="Search pigment or #id (e.g. vermilion, indigo, 42)…"
                  aria-label="Search Sanzo Wada palettes"
                  className="w-full h-8 pl-8 pr-7 rounded-md border border-hairline bg-canvas text-[12px] text-ink placeholder:text-ink-muted focus:border-accent"
                />
                {sanzoSearch && (
                  <button
                    type="button"
                    onClick={() => setSanzoSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                    aria-label="Clear search"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Swatch Count Filter Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', `All (${SANZO_WADA_COMBINATIONS.length})`],
                    [2, '2-Colour'],
                    [3, '3-Colour'],
                    [4, '4-Colour'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => setSanzoCountFilter(val)}
                    className={`h-7 px-2.5 rounded-md text-[11.5px] font-medium transition-colors border ${
                      sanzoCountFilter === val
                        ? 'bg-accent text-surface border-transparent'
                        : 'bg-canvas text-ink-secondary border-hairline hover:bg-hover hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Pigment Family Filter Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                {SANZO_FAMILY_LABELS.map((fam) => (
                  <button
                    key={fam.id}
                    type="button"
                    onClick={() => setSanzoFamilyFilter(fam.id)}
                    className={`h-7 px-2.5 rounded-md text-[11.5px] font-medium transition-colors border ${
                      sanzoFamilyFilter === fam.id
                        ? 'bg-elev text-ink border-accent'
                        : 'bg-canvas text-ink-secondary border-hairline hover:bg-hover hover:text-ink'
                    }`}
                  >
                    {fam.label}
                  </button>
                ))}
              </div>

              {/* 3-Column Palette Grid */}
              {filteredSanzo.length === 0 ? (
                <div className="p-8 text-center rounded-md border border-dashed border-hairline text-[12px] text-ink-muted">
                  No Sanzo Wada combinations match your filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {filteredSanzo.map((combo) => {
                    const selected = activeSanzo?.combinationId === combo.id;
                    return (
                      <button
                        key={combo.id}
                        type="button"
                        onClick={() => applySanzoCombination(combo.id, sanzoPolarity, 0)}
                        className={`text-left p-2.5 rounded-md border transition-colors ${
                          selected
                            ? 'border-accent bg-elev'
                            : 'border-hairline bg-canvas hover:bg-hover/65'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="font-mono text-[11.5px] font-semibold text-ink">
                            #{combo.id}
                          </span>
                          <div className="flex items-center gap-1">
                            {combo.swatches.map((sw, idx) => (
                              <span
                                key={idx}
                                className="w-3.5 h-3.5 rounded-sm border border-black/20 shrink-0"
                                style={{ backgroundColor: sw.hex }}
                                title={`${sw.name} (${sw.hex})`}
                              />
                            ))}
                          </div>
                        </div>
                        <div className="text-[11px] text-ink-secondary truncate" title={combo.title}>
                          {combo.title}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'presets' && (
            <div className="space-y-4">
              {categories.map((category) => {
                const presets = BUILTIN_THEMES.filter((t) => t.category === category);
                return (
                  <section key={category} className="space-y-2">
                    <h3 className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      {category === 'Sanzo Wada'
                        ? 'Sanzo Wada — Dictionary of Color Combinations'
                        : category === 'Accessibility'
                          ? 'Colourblind-Safe & High-Contrast'
                          : category === 'Sisstem88'
                            ? 'Sisstem88 Default'
                            : 'Editorial Paper & Dark'}
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {presets.map((preset) => {
                        const selected = preset.id === activePreset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => selectPreset(preset.id)}
                            className={`text-left p-2.5 rounded-md border transition-colors ${
                              selected
                                ? 'border-accent bg-elev'
                                : 'border-hairline bg-canvas hover:bg-hover/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="text-[12.5px] font-semibold text-ink">
                                {preset.name}
                              </span>
                              {selected && <Check className="w-3.5 h-3.5 text-accent shrink-0" />}
                            </div>
                            <p className="text-[11px] text-ink-muted line-clamp-2 mb-2">
                              {preset.description}
                            </p>
                            <div className="flex items-center gap-1">
                              {[
                                preset.tokens.bgCanvas,
                                preset.tokens.bgSurface,
                                preset.tokens.inkPrimary,
                                preset.tokens.accentPrimary,
                                preset.tokens.accentSecondary,
                                preset.tokens.tonePositive,
                                preset.tokens.toneWarning,
                                preset.tokens.toneDanger,
                              ].map((hex, i) => (
                                <span
                                  key={i}
                                  className="w-3.5 h-3.5 rounded-sm border border-black/20"
                                  style={{ backgroundColor: hex }}
                                  title={hex}
                                />
                              ))}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {tab === 'customise' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-ink-muted">
                  Changes apply live and persist in local storage.
                </span>
                {hasCustomOverrides && (
                  <button
                    type="button"
                    onClick={resetCustomTokens}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-hairline bg-elev hover:bg-hover text-[11.5px] text-ink"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {TOKEN_FIELDS.map(({ key, label, fallbackHex }) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-hairline bg-canvas"
                  >
                    <span className="text-[12px] text-ink-secondary truncate">{label}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="color"
                        value={toPickerHex(tokens[key] ?? fallbackHex, fallbackHex)}
                        onChange={(e) => updateToken(key, e.target.value)}
                        className="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"
                        aria-label={`${label} colour picker`}
                      />
                      <input
                        type="text"
                        value={tokens[key]}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (/^(#[0-9a-fA-F]{6}|rgba?\([^)]+\))$/.test(val)) {
                            updateToken(key, val);
                          }
                        }}
                        className="w-[82px] h-6 px-1.5 rounded border border-hairline bg-surface font-mono text-[10.5px] text-ink"
                        aria-label={`${label} colour value`}
                      />
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {tab === 'json' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-hairline bg-elev hover:bg-hover text-[12px] text-ink"
                >
                  <span>{copiedJson ? 'Copied JSON!' : 'Copy Theme JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportDownload}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-hairline bg-elev hover:bg-hover text-[12px] text-ink"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export .json</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-hairline bg-elev hover:bg-hover text-[12px] text-ink"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import .json File</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileImport}
                  className="hidden"
                />
              </div>

              <textarea
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                rows={7}
                placeholder='Paste theme JSON here (e.g. { "presetId": "sisstem88-dark", "tokens": { ... } })'
                className="w-full p-2.5 rounded-md border border-hairline bg-canvas font-mono text-[11.5px] text-ink"
              />

              <div className="flex items-center justify-between gap-2">
                {importFeedback ? (
                  <span
                    className="text-[12px] font-mono"
                    style={{
                      color: importFeedback.ok ? 'var(--tone-positive)' : 'var(--tone-danger)',
                    }}
                  >
                    {importFeedback.msg}
                  </span>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={handleApplyJson}
                  className="h-8 px-4 rounded-md bg-accent text-surface text-[12px] font-semibold hover:opacity-90"
                >
                  Apply JSON
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
