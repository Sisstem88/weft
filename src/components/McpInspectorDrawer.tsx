import React, { useEffect, useState, useCallback } from 'react';
import { X, Copy, Check, RefreshCw, Terminal } from 'lucide-react';
import { weftApi } from '../lib/api';
import { formatRelativeTime, formatTimestamp } from '../lib/format';
import type { McpActivityLog, ServerInfo } from '../types/weft';

interface McpInspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  serverInfo: ServerInfo | null;
  onServerInfoUpdate?: (info: ServerInfo) => void;
}

export const McpInspectorDrawer: React.FC<McpInspectorDrawerProps> = ({
  open,
  onClose,
  serverInfo,
  onServerInfoUpdate,
}) => {
  const [logs, setLogs] = useState<McpActivityLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const mcpUrl = serverInfo?.mcpUrl ?? 'http://127.0.0.1:8788/mcp';

  const loomConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        weft: {
          type: 'http',
          url: mcpUrl,
          enabled: true,
        },
      },
    },
    null,
    2,
  );

  const refreshLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [items, latestInfo] = await Promise.all([
        weftApi.getMcpLogs(),
        weftApi.getServerInfo().catch(() => null),
      ]);
      setLogs(items);
      if (latestInfo && onServerInfoUpdate) {
        onServerInfoUpdate(latestInfo);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load MCP logs');
    } finally {
      setLoading(false);
    }
  }, [onServerInfoUpdate]);

  useEffect(() => {
    if (!open) return;
    void refreshLogs();
    const timer = window.setInterval(() => {
      void refreshLogs();
    }, 3500);
    return () => window.clearInterval(timer);
  }, [open, refreshLogs]);

  if (!open) return null;

  const copyText = async (text: string, which: 'snippet' | 'url') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'snippet') {
        setCopiedSnippet(true);
        setTimeout(() => setCopiedSnippet(false), 1800);
      } else {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 1800);
      }
    } catch {
      // Clipboard fallback unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mcp-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="w-full max-w-[420px] h-full bg-surface border-l border-hairline-strong shadow-2xl flex flex-col">
        <div className="px-4 py-3 border-b border-hairline flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-accent" />
            <h2 id="mcp-drawer-title" className="font-display text-[14.5px] font-semibold text-ink">
              MCP Inspector
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded border border-hairline bg-canvas hover:bg-hover flex items-center justify-center text-ink-muted hover:text-ink"
            aria-label="Close MCP Inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {/* Compact Endpoint Status Bar */}
          <section className="p-3 rounded-md border border-hairline bg-canvas space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Streamable HTTP Endpoint
              </span>
              <span
                className="inline-flex items-center gap-1.5 font-mono text-[11px]"
                style={{
                  color: serverInfo?.mcpConnected
                    ? 'var(--tone-positive)'
                    : serverInfo?.httpListening || serverInfo
                      ? 'var(--accent-primary)'
                      : 'var(--tone-danger)',
                }}
              >
                <span>●</span>
                <span>
                  {serverInfo?.mcpConnected
                    ? 'Client Active'
                    : serverInfo?.httpListening || serverInfo
                      ? 'Listening'
                      : 'Offline'}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <code className="flex-1 px-2 py-1 rounded border border-hairline bg-surface font-mono text-[11.5px] text-ink truncate">
                {mcpUrl}
              </code>
              <button
                type="button"
                onClick={() => copyText(mcpUrl, 'url')}
                className="inline-flex items-center gap-1 px-2.5 h-7 rounded border border-hairline bg-elev hover:bg-hover text-[11px] text-ink shrink-0"
              >
                {copiedUrl ? <Check className="w-3 h-3 text-positive" /> : <Copy className="w-3 h-3" />}
                <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            {serverInfo && (
              <div className="text-[10.5px] font-mono text-ink-muted space-y-0.5 pt-0.5">
                <div className="truncate" title={serverInfo.dbPath}>
                  DB: <span className="text-ink-secondary">{serverInfo.dbPath}</span>
                </div>
                <div className="truncate" title={serverInfo.parallaxStagingDir}>
                  Stage: <span className="text-ink-secondary">{serverInfo.parallaxStagingDir}</span>
                </div>
              </div>
            )}
          </section>

          {/* Collapsible Loom mcp-servers.json Snippet */}
          <details className="rounded-md border border-hairline bg-canvas">
            <summary className="px-3 py-2 cursor-pointer font-mono text-[11px] text-ink-secondary hover:text-ink select-none flex items-center justify-between">
              <span>Loom mcp-servers.json snippet</span>
            </summary>
            <div className="px-3 pb-3 pt-1 border-t border-hairline space-y-2">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => copyText(loomConfigSnippet, 'snippet')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-hairline bg-elev hover:bg-hover text-[11px] text-ink"
                >
                  {copiedSnippet ? <Check className="w-3 h-3 text-positive" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedSnippet ? 'Copied' : 'Copy snippet'}</span>
                </button>
              </div>
              <pre className="p-2.5 rounded border border-hairline bg-surface font-mono text-[11px] text-ink-secondary overflow-x-auto">
                {loomConfigSnippet}
              </pre>
            </div>
          </details>

          {/* Live Tool Call Feed */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Live Tool Call Feed ({logs.length})
              </span>
              <button
                type="button"
                onClick={() => void refreshLogs()}
                disabled={loading}
                className="inline-flex items-center gap-1 h-6 px-2 rounded border border-hairline bg-elev hover:bg-hover text-[11px] text-ink disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {error && (
              <div className="p-2.5 rounded border border-danger/40 bg-danger/10 text-[11.5px] font-mono text-danger">
                {error}
              </div>
            )}

            {logs.length === 0 ? (
              <div className="p-5 text-center rounded-md border border-dashed border-hairline text-[12px] text-ink-muted">
                No MCP tool calls recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-md bg-canvas">
                {logs.map((entry) => (
                  <div key={entry.id} className="p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11.5px] font-semibold text-ink truncate">
                        {entry.toolName}
                      </span>
                      <div className="flex items-center gap-2 font-mono text-[10.5px] shrink-0">
                        <span
                          style={{
                            color:
                              entry.status === 'ok' ? 'var(--tone-positive)' : 'var(--tone-danger)',
                          }}
                        >
                          {entry.status.toUpperCase()}
                        </span>
                        <span className="text-ink-muted">{entry.durationMs}ms</span>
                      </div>
                    </div>
                    <p className="text-[11.5px] text-ink-secondary break-words">{entry.summary}</p>
                    <div
                      className="font-mono text-[10px] text-ink-muted"
                      title={formatTimestamp(entry.calledAt)}
                    >
                      {formatRelativeTime(entry.calledAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};
