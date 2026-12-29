import React, { useState, useRef, useEffect } from 'react';
import { Settings, User, Check, Radio, BookOpen } from 'lucide-react';
import type { AppMode, ServerInfo } from '../types/weft';
import { WeftLogo } from './WeftLogo';

interface TopNavBarProps {
  activeMode: AppMode;
  onSelectMode: (mode: AppMode) => void;
  operator: string;
  onChangeOperator: (name: string) => void;
  serverInfo: ServerInfo | null;
  onOpenMcpDrawer: () => void;
  onOpenThemeStudio: () => void;
  onOpenGuide: () => void;
  trackerCount: number;
  entityCount: number;
}

const MODES: Array<{ id: AppMode; label: string }> = [
  { id: 'trackers', label: 'Trackers' },
  { id: 'entities', label: 'Entities' },
  { id: 'builder', label: 'Builder' },
  { id: 'audit', label: 'Audit' },
];

const QUICK_OPERATORS = ['operator', 'lead', 'analyst'];

export const TopNavBar: React.FC<TopNavBarProps> = ({
  activeMode,
  onSelectMode,
  operator,
  onChangeOperator,
  serverInfo,
  onOpenMcpDrawer,
  onOpenThemeStudio,
  onOpenGuide,
  trackerCount,
  entityCount,
}) => {
  const [operatorMenuOpen, setOperatorMenuOpen] = useState(false);
  const [customName, setCustomName] = useState(operator);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCustomName(operator);
  }, [operator]);

  useEffect(() => {
    if (!operatorMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOperatorMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [operatorMenuOpen]);

  const mcpConnected = serverInfo?.mcpConnected ?? false;
  const httpListening = Boolean(serverInfo?.httpListening || serverInfo);

  const handleSaveCustomOperator = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customName.trim();
    if (trimmed) {
      onChangeOperator(trimmed);
      setOperatorMenuOpen(false);
    }
  };

  return (
    <header
      className="sticky top-0 z-30 h-[56px] w-full bg-surface border-b border-hairline px-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3 select-none"
      role="banner"
    >
      {/* Left: Theme-Reactive Woven-Grid Mark + WEFT + Local Operator Switcher */}
      <div className="flex items-center gap-2.5 min-w-0 justify-self-start">
        <div className="flex items-center gap-2.5 shrink-0" title="Weft">
          <WeftLogo className="w-[30px] h-[30px] shrink-0" />
          <span className="font-display text-[13px] font-bold tracking-[0.2em] text-ink whitespace-nowrap">
            WEFT
          </span>
        </div>

        <span className="w-px h-4 bg-hairline shrink-0" aria-hidden="true" />

        {/* Lightweight local operator badge/switcher */}
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            onClick={() => setOperatorMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded border border-hairline bg-elev hover:bg-hover text-[11.5px] font-mono text-ink-secondary hover:text-ink transition-colors"
            title="Switch local operator identity (sets createdBy / changedBy)"
            aria-expanded={operatorMenuOpen}
            aria-label="Operator identity switcher"
          >
            <User className="w-3 h-3 text-accent" />
            <span className="max-w-[110px] truncate">{operator}</span>
          </button>

          {operatorMenuOpen && (
            <div className="absolute left-0 top-9 w-60 rounded-md bg-surface border border-hairline-strong shadow-lg p-2.5 z-50">
              <div className="text-[10.5px] font-mono uppercase tracking-wider text-ink-muted mb-1.5">
                Active Operator (Audit Trail)
              </div>
              <div className="flex flex-col gap-1 mb-2">
                {QUICK_OPERATORS.map((op) => {
                  const active = op === operator;
                  return (
                    <button
                      key={op}
                      type="button"
                      onClick={() => {
                        onChangeOperator(op);
                        setOperatorMenuOpen(false);
                      }}
                      className={`flex items-center justify-between px-2 py-1 rounded text-left text-[12px] font-mono transition-colors ${
                        active
                          ? 'bg-elev text-ink font-semibold border border-hairline-strong'
                          : 'text-ink-secondary hover:bg-hover hover:text-ink'
                      }`}
                    >
                      <span>{op}</span>
                      {active && <Check className="w-3.5 h-3.5 text-accent" />}
                    </button>
                  );
                })}
              </div>
              <form onSubmit={handleSaveCustomOperator} className="flex items-center gap-1.5 pt-2 border-t border-hairline">
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Custom operator..."
                  className="flex-1 min-w-0 h-7 px-2 rounded border border-hairline bg-canvas text-[11.5px] font-mono text-ink"
                />
                <button
                  type="submit"
                  className="h-7 px-2.5 rounded bg-accent text-surface text-[11.5px] font-medium hover:opacity-90"
                >
                  Set
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Centre: Segmented Pill Mode Switcher */}
      <nav
        className="flex items-center justify-center justify-self-center"
        aria-label="Primary Weft Navigation"
      >
        <div className="inline-flex items-center gap-1 p-1 rounded-[9px] bg-canvas border border-hairline">
          {MODES.map((m) => {
            const active = activeMode === m.id;
            const countBadge =
              m.id === 'trackers' ? trackerCount : m.id === 'entities' ? entityCount : null;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMode(m.id)}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-[6px] text-[12.5px] font-medium transition-colors ${
                  active
                    ? 'bg-surface text-ink border border-hairline-strong shadow-xs'
                    : 'text-ink-muted hover:text-ink hover:bg-hover/60 border border-transparent'
                }`}
              >
                <span>{m.label}</span>
                {countBadge !== null && (
                  <span className="font-mono text-[10.5px] px-1.5 py-0.2 rounded bg-elev text-ink-secondary">
                    {countBadge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Right: MCP Status Pill + Theme Studio Trigger */}
      <div className="flex items-center gap-2 justify-self-end">
        <button
          type="button"
          onClick={onOpenMcpDrawer}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-hairline bg-elev hover:bg-hover text-[11.5px] font-mono transition-colors"
          title="Open MCP Inspector Drawer"
        >
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{
              backgroundColor: mcpConnected
                ? 'var(--tone-positive)'
                : httpListening
                  ? 'var(--accent-primary)'
                  : 'var(--tone-danger)',
            }}
            aria-hidden="true"
          />
          <Radio className="w-3 h-3 text-ink-muted" />
          <span className="text-ink">
            {mcpConnected ? 'MCP Active' : httpListening ? 'MCP Ready' : 'MCP Offline'}
          </span>
        </button>

        <span className="w-px h-4 bg-hairline shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={onOpenGuide}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded border border-hairline bg-elev hover:bg-hover text-[12px] text-ink-secondary hover:text-ink transition-colors"
          title="Step-by-step guide to building and weaving trackers"
          aria-label="Open Weft Guide"
        >
          <BookOpen className="w-3.5 h-3.5 text-accent" />
          <span className="hidden sm:inline">Guide</span>
        </button>

        <button
          type="button"
          onClick={onOpenThemeStudio}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded border border-hairline bg-elev hover:bg-hover text-[12px] text-ink-secondary hover:text-ink transition-colors"
          title="Open Theme Studio & Colourblind Modes"
          aria-label="Open Theme Studio"
        >
          <span
            className="w-2.5 h-2.5 rounded-full border border-hairline-strong"
            style={{ backgroundColor: 'var(--accent-primary)' }}
            aria-hidden="true"
          />
          <Settings className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Theme</span>
        </button>
      </div>
    </header>
  );
};
