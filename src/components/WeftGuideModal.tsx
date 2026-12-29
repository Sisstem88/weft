import React from 'react';
import { X, ArrowRight, Layers, Users, Wrench, History, Link2, Sparkles } from 'lucide-react';
import type { AppMode } from '../types/weft';
import { WeftLogo } from './WeftLogo';

interface WeftGuideModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (mode: AppMode) => void;
}

export const WeftGuideModal: React.FC<WeftGuideModalProps> = ({ open, onClose, onNavigate }) => {
  if (!open) return null;

  const jumpTo = (mode: AppMode) => {
    onNavigate(mode);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="weft-guide-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[86vh] bg-surface border border-hairline-strong rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <WeftLogo className="w-7 h-7 shrink-0" />
            <div>
              <h2 id="weft-guide-title" className="font-display text-[15px] font-semibold text-ink">
                How to Build &amp; Weave Trackers in Weft
              </h2>
              <p className="text-[11.5px] text-ink-muted">
                Step-by-step walkthrough for creating structured trackers and linking them together
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded border border-hairline bg-canvas hover:bg-hover flex items-center justify-center text-ink-muted hover:text-ink"
            aria-label="Close Weft Guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5 text-[12.5px] text-ink-secondary">
          {/* Core Concept */}
          <section className="p-3.5 rounded-md border border-hairline bg-canvas space-y-1.5">
            <div className="flex items-center gap-2 font-display text-[13px] font-semibold text-ink">
              <Link2 className="w-4 h-4 text-accent" />
              <span>How Weft Links Trackers Together</span>
            </div>
            <p className="leading-relaxed">
              In Weft, <strong>Trackers</strong> are your structured logs (tables), and{' '}
              <strong>Shared Entities</strong> are the people, devices, sites, clients, or assets
              that appear across multiple trackers. Whenever two trackers include an{' '}
              <code className="font-mono text-[11.5px] px-1 py-0.5 rounded bg-elev text-ink">
                Entity Ref
              </code>{' '}
              field pointing to the same entity type, Weft automatically weaves them together into
              cross-tracker timelines and relational DuckDB SQL views (<code className="font-mono text-[11.5px]">v_&lt;slug&gt;</code>).
            </p>
          </section>

          {/* 4 Steps */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-md border border-hairline bg-canvas space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-accent font-semibold">
                  Step 1 · Builder
                </span>
                <Wrench className="w-3.5 h-3.5 text-ink-muted" />
              </div>
              <h3 className="font-display text-[13.5px] font-semibold text-ink">
                Create Your First Tracker
              </h3>
              <p className="text-[12px] leading-relaxed">
                Open <strong>Builder</strong> in the top bar and click <strong>New Tracker</strong>{' '}
                (or import a CSV/Excel spreadsheet). Give it a title (heading), description
                (subheading), and add your columns: Text, Number, Date, Select (categories with
                status tones), or <strong>Entity Ref</strong>.
              </p>
              <button
                type="button"
                onClick={() => jumpTo('builder')}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:underline"
              >
                <span>Open Builder</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="p-3.5 rounded-md border border-hairline bg-canvas space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-accent font-semibold">
                  Step 2 · Entities
                </span>
                <Users className="w-3.5 h-3.5 text-ink-muted" />
              </div>
              <h3 className="font-display text-[13.5px] font-semibold text-ink">
                Populate Shared Entities
              </h3>
              <p className="text-[12px] leading-relaxed">
                As soon as a tracker uses an <strong>Entity Ref</strong> type (for example{' '}
                <code className="font-mono text-[11px]">equipment</code> or{' '}
                <code className="font-mono text-[11px]">owner</code>), that type appears in the
                left rail of <strong>Entities</strong>. Add your items there once—every tracker
                will share them with zero duplicate typing.
              </p>
              <button
                type="button"
                onClick={() => jumpTo('entities')}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:underline"
              >
                <span>Open Entities</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="p-3.5 rounded-md border border-hairline bg-canvas space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-accent font-semibold">
                  Step 3 · Weave Multiple Trackers
                </span>
                <Layers className="w-3.5 h-3.5 text-ink-muted" />
              </div>
              <h3 className="font-display text-[13.5px] font-semibold text-ink">
                Link Tracker B to the Same Entities
              </h3>
              <p className="text-[12px] leading-relaxed">
                Build a second tracker in <strong>Builder</strong> and add an{' '}
                <strong>Entity Ref</strong> field using the <em>exact same</em> entity type name
                (e.g. <code className="font-mono text-[11px]">equipment</code>). Add Quick-Log
                presets (<code className="font-mono text-[11px]">Alt+1..9</code>) for rapid data
                entry in <strong>Trackers</strong>.
              </p>
              <button
                type="button"
                onClick={() => jumpTo('trackers')}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:underline"
              >
                <span>Open Trackers</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="p-3.5 rounded-md border border-hairline bg-canvas space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-accent font-semibold">
                  Step 4 · Timelines, Audit &amp; Loom MCP
                </span>
                <History className="w-3.5 h-3.5 text-ink-muted" />
              </div>
              <h3 className="font-display text-[13.5px] font-semibold text-ink">
                Explore Linked History &amp; Query with AI
              </h3>
              <p className="text-[12px] leading-relaxed">
                Click any entity in <strong>Entities</strong> to see its combined timeline across
                every linked tracker. Every edit is tracked in <strong>Audit</strong>, and{' '}
                <strong>Loom</strong> can build trackers, log entries, run SQL joins across{' '}
                <code className="font-mono text-[11px]">v_&lt;slug&gt;</code> views, or export to
                Parallax via MCP.
              </p>
              <button
                type="button"
                onClick={() => jumpTo('audit')}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:underline"
              >
                <span>Open Audit</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Concrete Multi-Tracker Weaving Example */}
          <section className="p-3.5 rounded-md border border-hairline bg-elev/50 space-y-2">
            <div className="flex items-center gap-2 font-display text-[13px] font-semibold text-ink">
              <Sparkles className="w-4 h-4 text-accent" />
              <span>Example: Weaving 3 Trackers Together</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11.5px]">
              <div className="p-2.5 rounded border border-hairline bg-surface space-y-1">
                <div className="font-semibold text-ink">1. Asset Register</div>
                <div className="font-mono text-[10.5px] text-ink-muted">v_asset_register</div>
                <p className="text-ink-secondary">
                  Fields: <code className="font-mono">asset</code> (Entity Ref:{' '}
                  <strong>asset</strong>), <code className="font-mono">location</code>,{' '}
                  <code className="font-mono">status</code> (Select).
                </p>
              </div>
              <div className="p-2.5 rounded border border-hairline bg-surface space-y-1">
                <div className="font-semibold text-ink">2. Maintenance Log</div>
                <div className="font-mono text-[10.5px] text-ink-muted">v_maintenance_log</div>
                <p className="text-ink-secondary">
                  Fields: <code className="font-mono">asset</code> (Entity Ref:{' '}
                  <strong>asset</strong>), <code className="font-mono">technician</code> (Entity
                  Ref: <strong>staff</strong>), <code className="font-mono">cost</code>.
                </p>
              </div>
              <div className="p-2.5 rounded border border-hairline bg-surface space-y-1">
                <div className="font-semibold text-ink">3. Incident Reports</div>
                <div className="font-mono text-[10.5px] text-ink-muted">v_incident_reports</div>
                <p className="text-ink-secondary">
                  Fields: <code className="font-mono">asset</code> (Entity Ref:{' '}
                  <strong>asset</strong>), <code className="font-mono">reported_by</code> (Entity
                  Ref: <strong>staff</strong>), <code className="font-mono">severity</code>.
                </p>
              </div>
            </div>
            <p className="text-[11.5px] text-ink-muted">
              Because all three trackers reference the shared <strong>asset</strong> entity type,
              opening any single asset in <strong>Entities</strong> shows its register details,
              maintenance history, and incident reports in one chronological feed—and Loom can join{' '}
              <code className="font-mono">v_asset_register</code>,{' '}
              <code className="font-mono">v_maintenance_log</code>, and{' '}
              <code className="font-mono">v_incident_reports</code> with standard SQL.
            </p>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-hairline bg-surface flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={() => jumpTo('builder')}
            className="h-8 px-3.5 rounded bg-accent text-surface text-[12px] font-semibold hover:opacity-90"
          >
            Start in Builder
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded border border-hairline bg-elev hover:bg-hover text-[12px] text-ink"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
