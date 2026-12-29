import React from 'react';
import type { SharedEntity, TrackerField } from '../types/weft';
import { CommandCombobox, type ComboboxOption } from './CommandCombobox';
import { getMarkerGlyph } from './StatusBadge';
import { useTheme } from '../store/themeStore';

interface DynamicFieldInputProps {
  field: TrackerField;
  value: unknown;
  onChange: (value: unknown) => void;
  entities: SharedEntity[];
  onAdvanceFocus?: () => void;
  onSubmitShortcut?: () => void;
  inputRef?: (el: HTMLElement | null) => void;
  recentBucketKey?: string;
}

const TONE_COLOR = {
  neutral: 'var(--ink-secondary)',
  accent: 'var(--accent-primary)',
  positive: 'var(--tone-positive)',
  warning: 'var(--tone-warning)',
  danger: 'var(--tone-danger)',
};

export const DynamicFieldInput: React.FC<DynamicFieldInputProps> = ({
  field,
  value,
  onChange,
  entities,
  onAdvanceFocus,
  onSubmitShortcut,
  inputRef,
  recentBucketKey,
}) => {
  const { effectiveShowMarkers } = useTheme();

  const handleBasicKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      onSubmitShortcut?.();
      return;
    }
    if (e.key === 'Enter' && e.currentTarget.tagName !== 'TEXTAREA') {
      e.preventDefault();
      if (onAdvanceFocus) {
        onAdvanceFocus();
      } else {
        onSubmitShortcut?.();
      }
    }
  };

  // 1. Entity reference -> CommandCombobox
  if (field.fieldType === 'entity_ref') {
    const targetType = field.config.entityType;
    const filtered = entities.filter(
      (ent) => !targetType || ent.entityType === targetType,
    );
    const options: ComboboxOption[] = filtered.map((ent) => ({
      value: ent.entityId,
      label: ent.displayName,
      sublabel: ent.entityType,
      inactive: !ent.isActive,
    }));
    return (
      <CommandCombobox
        id={`field-${field.fieldKey}`}
        ariaLabel={field.label}
        options={options}
        value={typeof value === 'string' ? value : ''}
        onChange={(v) => onChange(v)}
        onAdvanceFocus={onAdvanceFocus}
        recentBucketKey={recentBucketKey}
        placeholder={field.config.placeholder || `Select ${targetType || 'entity'}...`}
        inputRef={(el) => inputRef?.(el)}
        required={field.isRequired}
      />
    );
  }

  // 2. Select -> Sleek Segmented Strip (<= 4 options or explicit radio_pills) OR Combobox (> 4)
  if (field.fieldType === 'select') {
    const opts = field.config.options ?? [];
    const usePills =
      field.inputStyle === 'radio_pills' ||
      (field.inputStyle === 'auto' && opts.length > 0 && opts.length <= 4);

    if (usePills) {
      const currentVal = typeof value === 'string' ? value : '';
      return (
        <div
          ref={(el) => inputRef?.(el)}
          tabIndex={0}
          role="radiogroup"
          aria-label={field.label}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              onSubmitShortcut?.();
              return;
            }
            if (e.key >= '1' && e.key <= '4') {
              const idx = Number(e.key) - 1;
              if (opts[idx]) {
                e.preventDefault();
                onChange(opts[idx].value);
                if (onAdvanceFocus) {
                  requestAnimationFrame(() => onAdvanceFocus());
                }
              }
              return;
            }
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
              e.preventDefault();
              if (opts.length === 0) return;
              const curIdx = opts.findIndex((o) => o.value === currentVal);
              const next = opts[(curIdx + 1) % opts.length];
              if (next) onChange(next.value);
              return;
            }
            if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (opts.length === 0) return;
              const curIdx = opts.findIndex((o) => o.value === currentVal);
              const prev = opts[(curIdx - 1 + opts.length) % opts.length];
              if (prev) onChange(prev.value);
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              if (onAdvanceFocus) {
                onAdvanceFocus();
              } else {
                onSubmitShortcut?.();
              }
            }
          }}
          className="inline-flex flex-wrap w-full items-center bg-canvas border border-hairline rounded-md p-0.5 gap-0.5 focus:border-accent"
        >
          {opts.map((opt, idx) => {
            const active = opt.value === currentVal;
            const tone = opt.tone ?? 'neutral';
            const glyph =
              opt.marker === 'none'
                ? ''
                : effectiveShowMarkers || opt.marker
                  ? getMarkerGlyph(opt.marker, tone)
                  : '●';
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={-1}
                onClick={() => {
                  onChange(opt.value);
                  if (onAdvanceFocus) {
                    requestAnimationFrame(() => onAdvanceFocus());
                  }
                }}
                className={`flex-auto min-w-fit inline-flex items-center justify-center gap-1 h-7 px-2 rounded text-[11.5px] transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-elev text-ink border border-hairline-strong font-medium'
                    : 'text-ink-muted hover:text-ink hover:bg-hover/60 border border-transparent'
                }`}
                title={idx < 4 ? `Press ${idx + 1} when focused` : undefined}
              >
                {idx < 4 && (
                  <span className="font-mono text-[9.5px] opacity-60 leading-none">
                    {idx + 1}
                  </span>
                )}
                {glyph && (
                  <span
                    aria-hidden="true"
                    className="text-[8.5px] leading-none shrink-0"
                    style={{ color: TONE_COLOR[tone] }}
                  >
                    {glyph}
                  </span>
                )}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      );
    }

    const comboOptions: ComboboxOption[] = opts.map((o) => ({
      value: o.value,
      label: o.label,
      tone: o.tone,
      marker: o.marker,
    }));

    return (
      <CommandCombobox
        id={`field-${field.fieldKey}`}
        ariaLabel={field.label}
        options={comboOptions}
        value={typeof value === 'string' ? value : ''}
        onChange={(v) => onChange(v)}
        onAdvanceFocus={onAdvanceFocus}
        recentBucketKey={recentBucketKey}
        placeholder={field.config.placeholder || `Choose ${field.label.toLowerCase()}...`}
        inputRef={(el) => inputRef?.(el)}
        required={field.isRequired}
      />
    );
  }

  // 3. Boolean -> Compact Spacebar Toggle Row
  if (field.fieldType === 'boolean') {
    const checked = Boolean(value);
    return (
      <button
        id={`field-${field.fieldKey}`}
        ref={(el) => inputRef?.(el)}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={field.label}
        onClick={() => onChange(!checked)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            onSubmitShortcut?.();
            return;
          }
          if (e.key === ' ') {
            e.preventDefault();
            onChange(!checked);
            return;
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            if (onAdvanceFocus) {
              onAdvanceFocus();
            } else {
              onSubmitShortcut?.();
            }
          }
        }}
        className={`w-full h-8 px-2.5 rounded-md border bg-canvas text-left flex items-center justify-between text-[12.5px] transition-colors focus:border-accent ${
          checked
            ? 'border-hairline-strong text-ink font-medium'
            : 'border-hairline text-ink-secondary hover:border-hairline-strong'
        }`}
        title="Press Spacebar to toggle, Enter to advance"
      >
        <span className="inline-flex items-center gap-2">
          <span
            className="w-3.5 h-3.5 rounded-sm border flex items-center justify-center text-[9.5px] font-mono transition-colors"
            style={{
              borderColor: checked ? 'var(--tone-positive)' : 'var(--border-strong)',
              backgroundColor: checked ? 'var(--tone-positive)' : 'transparent',
              color: checked ? 'var(--bg-canvas)' : 'transparent',
            }}
            aria-hidden="true"
          >
            ✓
          </span>
          <span>{checked ? 'Yes' : 'No'}</span>
        </span>
      </button>
    );
  }

  // 4. Textarea
  if (field.fieldType === 'textarea' || field.inputStyle === 'textarea') {
    return (
      <textarea
        id={`field-${field.fieldKey}`}
        ref={(el) => inputRef?.(el)}
        rows={2}
        value={typeof value === 'string' ? value : value == null ? '' : String(value)}
        placeholder={field.config.placeholder ?? ''}
        required={field.isRequired}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleBasicKeyDown}
        className="w-full px-2.5 py-1.5 rounded-md border border-hairline bg-canvas text-[12.5px] text-ink placeholder:text-ink-muted focus:border-accent resize-y transition-colors"
      />
    );
  }

  // 5. Number
  if (field.fieldType === 'number') {
    return (
      <input
        id={`field-${field.fieldKey}`}
        ref={(el) => inputRef?.(el)}
        type="number"
        step="any"
        min={field.config.min}
        max={field.config.max}
        value={value === null || value === undefined ? '' : String(value)}
        placeholder={field.config.placeholder ?? '0'}
        required={field.isRequired}
        onChange={(e) => {
          const raw = e.target.value;
          onChange(raw === '' ? '' : Number(raw));
        }}
        onKeyDown={handleBasicKeyDown}
        className="w-full h-8 px-2.5 rounded-md border border-hairline bg-canvas font-mono text-[12.5px] text-ink placeholder:text-ink-muted focus:border-accent transition-colors"
      />
    );
  }

  // 6. Date / Datetime
  if (field.fieldType === 'date' || field.fieldType === 'datetime') {
    const inputType = field.fieldType === 'date' ? 'date' : 'datetime-local';
    let strVal = typeof value === 'string' ? value : '';
    if (field.fieldType === 'date' && strVal.length > 10) {
      strVal = strVal.slice(0, 10);
    } else if (field.fieldType === 'datetime' && strVal.length > 16) {
      strVal = strVal.slice(0, 16);
    }
    return (
      <input
        id={`field-${field.fieldKey}`}
        ref={(el) => inputRef?.(el)}
        type={inputType}
        value={strVal}
        required={field.isRequired}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleBasicKeyDown}
        className="w-full h-8 px-2.5 rounded-md border border-hairline bg-canvas font-mono text-[12px] text-ink focus:border-accent transition-colors"
      />
    );
  }

  // 7. Default Text
  return (
    <input
      id={`field-${field.fieldKey}`}
      ref={(el) => inputRef?.(el)}
      type="text"
      value={typeof value === 'string' ? value : value == null ? '' : String(value)}
      placeholder={field.config.placeholder ?? ''}
      pattern={field.config.pattern}
      required={field.isRequired}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={handleBasicKeyDown}
      className="w-full h-8 px-2.5 rounded-md border border-hairline bg-canvas text-[12.5px] text-ink placeholder:text-ink-muted focus:border-accent transition-colors"
    />
  );
};
