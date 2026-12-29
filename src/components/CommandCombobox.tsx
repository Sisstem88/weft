import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { fuzzyScore, getRecentPicks, pushRecentPick } from '../lib/format';
import { StatusBadge } from './StatusBadge';
import type { SelectTone, StatusMarker } from '../types/weft';

export interface ComboboxOption {
  value: string;
  label: string;
  sublabel?: string;
  tone?: SelectTone;
  marker?: StatusMarker;
  inactive?: boolean;
}

interface CommandComboboxProps {
  id?: string;
  options: ComboboxOption[];
  value: string;
  onChange: (value: string) => void;
  onAdvanceFocus?: () => void;
  recentBucketKey?: string;
  placeholder?: string;
  ariaLabel?: string;
  inputRef?: (el: HTMLInputElement | null) => void;
  required?: boolean;
  disabled?: boolean;
}

export const CommandCombobox: React.FC<CommandComboboxProps> = ({
  id,
  options,
  value,
  onChange,
  onAdvanceFocus,
  recentBucketKey,
  placeholder = 'Search or select...',
  ariaLabel,
  inputRef,
  required,
  disabled,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [recentValues, setRecentValues] = useState<string[]>(() =>
    recentBucketKey ? getRecentPicks(recentBucketKey) : [],
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const localInputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  useEffect(() => {
    if (!open) {
      setQuery('');
    }
  }, [open, value]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const rankedOptions = useMemo(() => {
    const recentRank = new Map<string, number>();
    recentValues.forEach((v, idx) => recentRank.set(v, idx));

    const scored = options
      .map((opt) => {
        const searchStr = `${opt.label} ${opt.sublabel ?? ''} ${opt.value}`;
        const score = fuzzyScore(query, searchStr);
        return { opt, score };
      })
      .filter((item) => item.score >= 0);

    scored.sort((a, b) => {
      if (!query.trim()) {
        const ar = recentRank.get(a.opt.value);
        const br = recentRank.get(b.opt.value);
        if (ar !== undefined && br !== undefined) return ar - br;
        if (ar !== undefined) return -1;
        if (br !== undefined) return 1;
        if (Boolean(a.opt.inactive) !== Boolean(b.opt.inactive)) {
          return a.opt.inactive ? 1 : -1;
        }
      }
      if (b.score !== a.score) return b.score - a.score;
      return a.opt.label.localeCompare(b.opt.label);
    });

    return scored.map((s) => ({
      ...s.opt,
      isRecent: !query.trim() && recentRank.has(s.opt.value),
    }));
  }, [options, query, recentValues]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [query, open]);

  const commitSelection = (opt: ComboboxOption) => {
    onChange(opt.value);
    if (recentBucketKey) {
      setRecentValues(pushRecentPick(recentBucketKey, opt.value));
    }
    setOpen(false);
    setQuery('');
    if (onAdvanceFocus) {
      requestAnimationFrame(() => onAdvanceFocus());
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (rankedOptions.length > 0) {
        setHighlightIndex((i) => (i + 1) % rankedOptions.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (rankedOptions.length > 0) {
        setHighlightIndex((i) => (i - 1 + rankedOptions.length) % rankedOptions.length);
      }
      return;
    }
    if (e.key === 'Enter') {
      if (open && rankedOptions.length > 0) {
        e.preventDefault();
        const chosen = rankedOptions[Math.min(highlightIndex, rankedOptions.length - 1)];
        if (chosen) commitSelection(chosen);
      } else if (!open && value && onAdvanceFocus) {
        e.preventDefault();
        onAdvanceFocus();
      } else if (!open) {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setQuery('');
      }
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const displayInputValue = open ? query : selectedOption ? selectedOption.label : '';

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <input
          id={id}
          ref={(el) => {
            localInputRef.current = el;
            inputRef?.(el);
          }}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-label={ariaLabel}
          required={required && !value}
          disabled={disabled}
          value={displayInputValue}
          placeholder={selectedOption ? selectedOption.label : placeholder}
          onFocus={() => {
            setOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            if (!open) setOpen(true);
            setQuery(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          className="w-full h-8 pl-2.5 pr-11 rounded-md border border-hairline bg-canvas text-[12.5px] text-ink placeholder:text-ink-muted focus:border-accent transition-colors"
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {value && !disabled && (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                onChange('');
                setQuery('');
                localInputRef.current?.focus();
              }}
              className="p-0.5 rounded text-ink-muted hover:text-ink hover:bg-hover"
              title="Clear selection"
              aria-label="Clear selection"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={() => {
              setOpen((v) => !v);
              localInputRef.current?.focus();
            }}
            className="p-0.5 rounded text-ink-muted hover:text-ink"
            aria-label="Toggle options"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-md border border-hairline-strong bg-surface shadow-xl z-40 py-1"
        >
          {rankedOptions.length === 0 ? (
            <div className="px-3 py-2 text-[12px] text-ink-muted">No matching options</div>
          ) : (
            rankedOptions.map((opt, idx) => {
              const highlighted = idx === highlightIndex;
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setHighlightIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitSelection(opt);
                  }}
                  className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 text-[12.5px] transition-colors ${
                    highlighted ? 'bg-hover text-ink' : 'text-ink-secondary'
                  } ${selected ? 'font-semibold text-ink' : ''}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {opt.tone ? (
                      <StatusBadge
                        label={opt.label}
                        tone={opt.tone}
                        marker={opt.marker}
                        compact
                      />
                    ) : (
                      <span className="truncate">{opt.label}</span>
                    )}
                    {opt.sublabel && (
                      <span className="font-mono text-[10px] text-ink-muted truncate">
                        {opt.sublabel}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {opt.isRecent && (
                      <span className="font-mono text-[9.5px] uppercase text-ink-muted">
                        recent
                      </span>
                    )}
                    {opt.inactive && (
                      <span className="font-mono text-[9.5px] uppercase text-ink-muted">
                        inactive
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
