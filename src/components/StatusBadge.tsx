import React from 'react';
import type { SelectOption, SelectTone, StatusMarker } from '../types/weft';
import { useTheme } from '../store/themeStore';

const MARKER_GLYPH: Record<StatusMarker, string> = {
  circle: '●',
  triangle: '▲',
  square: '■',
  diamond: '◆',
  cross: '✕',
  none: '',
};

const TONE_DEFAULT_MARKER: Record<SelectTone, StatusMarker> = {
  neutral: 'circle',
  accent: 'diamond',
  positive: 'circle',
  warning: 'triangle',
  danger: 'cross',
};

const TONE_COLOR: Record<SelectTone, string> = {
  neutral: 'var(--ink-secondary)',
  accent: 'var(--accent-primary)',
  positive: 'var(--tone-positive)',
  warning: 'var(--tone-warning)',
  danger: 'var(--tone-danger)',
};

const PILL_STYLE: Record<SelectTone, { color: string; borderColor: string; backgroundColor: string }> = {
  neutral: {
    color: 'var(--ink-secondary)',
    borderColor: 'var(--border-hairline)',
    backgroundColor: 'var(--bg-elev)',
  },
  accent: {
    color: 'var(--accent-primary)',
    borderColor: 'color-mix(in srgb, var(--accent-primary) 38%, transparent)',
    backgroundColor: 'color-mix(in srgb, var(--accent-primary) 10%, transparent)',
  },
  positive: {
    color: 'var(--tone-positive)',
    borderColor: 'color-mix(in srgb, var(--tone-positive) 40%, transparent)',
    backgroundColor: 'color-mix(in srgb, var(--tone-positive) 11%, transparent)',
  },
  warning: {
    color: 'var(--tone-warning)',
    borderColor: 'color-mix(in srgb, var(--tone-warning) 42%, transparent)',
    backgroundColor: 'color-mix(in srgb, var(--tone-warning) 12%, transparent)',
  },
  danger: {
    color: 'var(--tone-danger)',
    borderColor: 'color-mix(in srgb, var(--tone-danger) 42%, transparent)',
    backgroundColor: 'color-mix(in srgb, var(--tone-danger) 11%, transparent)',
  },
};

export function getMarkerGlyph(marker?: StatusMarker, tone?: SelectTone): string {
  const effective = marker && marker !== 'none' ? marker : TONE_DEFAULT_MARKER[tone ?? 'neutral'];
  return MARKER_GLYPH[effective] ?? '●';
}

interface StatusBadgeProps {
  option?: SelectOption;
  label?: string;
  tone?: SelectTone;
  marker?: StatusMarker;
  forceMarker?: boolean;
  compact?: boolean;
  variant?: 'inline' | 'pill';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  option,
  label,
  tone,
  marker,
  forceMarker = false,
  compact = false,
  variant = 'inline',
}) => {
  const { effectiveShowMarkers } = useTheme();
  const resolvedTone: SelectTone = option?.tone ?? tone ?? 'neutral';
  const resolvedMarker: StatusMarker = option?.marker ?? marker ?? TONE_DEFAULT_MARKER[resolvedTone];
  const resolvedLabel = option?.label ?? label ?? '';

  // In accessibility/colourblind mode, always use the distinct geometric shape;
  // otherwise use option's explicit marker or a quiet coloured dot.
  const glyph =
    resolvedMarker === 'none'
      ? ''
      : effectiveShowMarkers || forceMarker || option?.marker
        ? MARKER_GLYPH[resolvedMarker] || MARKER_GLYPH[TONE_DEFAULT_MARKER[resolvedTone]]
        : '●';

  if (variant === 'pill') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded border font-medium leading-none whitespace-nowrap ${
          compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-1 text-[11.5px]'
        }`}
        style={PILL_STYLE[resolvedTone]}
      >
        {glyph && (
          <span aria-hidden="true" className="text-[9.5px] leading-none">
            {glyph}
          </span>
        )}
        <span>{resolvedLabel}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-medium leading-none whitespace-nowrap ${
        compact ? 'text-[12px]' : 'text-[12.5px]'
      }`}
      style={{ color: 'var(--ink-primary)' }}
    >
      {glyph && (
        <span
          aria-hidden="true"
          className="text-[9.5px] leading-none shrink-0"
          style={{ color: TONE_COLOR[resolvedTone] }}
        >
          {glyph}
        </span>
      )}
      <span className="text-ink-secondary">{resolvedLabel}</span>
    </span>
  );
};
