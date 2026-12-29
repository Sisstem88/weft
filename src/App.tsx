import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, AlertCircle } from 'lucide-react';
import { weftApi } from './lib/api';
import { ThemeProvider } from './store/themeStore';
import type {
  AppMode,
  ServerInfo,
  SharedEntity,
  Tracker,
  TrackerField,
  TrackerPreset,
} from './types/weft';
import { TopNavBar } from './components/TopNavBar';
import { TrackersWorkspace } from './components/TrackersWorkspace';
import { EntitiesWorkspace } from './components/EntitiesWorkspace';
import { BuilderWorkspace } from './components/BuilderWorkspace';
import { AuditWorkspace } from './components/AuditWorkspace';
import { ThemeStudioModal } from './components/ThemeStudioModal';
import { McpInspectorDrawer } from './components/McpInspectorDrawer';
import { WeftGuideModal } from './components/WeftGuideModal';

const OPERATOR_STORAGE_KEY = 'weft.operator.v1';

function loadOperator(): string {
  try {
    const val = localStorage.getItem(OPERATOR_STORAGE_KEY);
    return val && val.trim() ? val.trim() : 'operator';
  } catch {
    return 'operator';
  }
}

const WeftShell: React.FC = () => {
  const [activeMode, setActiveMode] = useState<AppMode>('trackers');
  const [operator, setOperator] = useState<string>(loadOperator);

  const [trackers, setTrackers] = useState<Tracker[]>([]);
  const [fieldsByTracker, setFieldsByTracker] = useState<Record<string, TrackerField[]>>({});
  const [presetsByTracker, setPresetsByTracker] = useState<Record<string, TrackerPreset[]>>({});
  const [entities, setEntities] = useState<SharedEntity[]>([]);
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [selectedSlug, setSelectedSlug] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [mcpDrawerOpen, setMcpDrawerOpen] = useState(false);
  const [guideModalOpen, setGuideModalOpen] = useState(false);

  const handleChangeOperator = (name: string) => {
    setOperator(name);
    try {
      localStorage.setItem(OPERATOR_STORAGE_KEY, name);
    } catch {
      // Ignore storage error
    }
  };

  const loadWorkspace = useCallback(async (focusSlug?: string) => {
    try {
      setLoadError(null);
      const data = await weftApi.getWorkspace();
      setTrackers(data.trackers);
      setFieldsByTracker(data.fieldsByTracker);
      setPresetsByTracker(data.presetsByTracker);
      setEntities(data.entities);
      setServerInfo(data.serverInfo);

      setSelectedSlug((prev) => {
        if (focusSlug && data.trackers.some((t) => t.slug === focusSlug)) {
          return focusSlug;
        }
        if (prev && data.trackers.some((t) => t.slug === prev)) {
          return prev;
        }
        const firstActive = data.trackers.find((t) => t.status === 'active') ?? data.trackers[0];
        return firstActive?.slug ?? '';
      });
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to reach Weft backend server.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Lightweight MCP / server heartbeat every 10s
  useEffect(() => {
    const timer = window.setInterval(() => {
      weftApi
        .getServerInfo()
        .then((info) => setServerInfo(info))
        .catch(() => {
          setServerInfo((prev) => (prev ? { ...prev, mcpConnected: false } : prev));
        });
    }, 10000);
    return () => window.clearInterval(timer);
  }, []);

  // Global Escape handler to close overlays cleanly
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (themeModalOpen) setThemeModalOpen(false);
        if (mcpDrawerOpen) setMcpDrawerOpen(false);
        if (guideModalOpen) setGuideModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [themeModalOpen, mcpDrawerOpen, guideModalOpen]);

  const handleRecordCountDelta = useCallback((trackerId: string, delta: number) => {
    setTrackers((prev) =>
      prev.map((t) =>
        t.trackerId === trackerId
          ? { ...t, recordCount: Math.max(0, t.recordCount + delta) }
          : t,
      ),
    );
  }, []);

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-canvas text-ink">
      <TopNavBar
        activeMode={activeMode}
        onSelectMode={setActiveMode}
        operator={operator}
        onChangeOperator={handleChangeOperator}
        serverInfo={serverInfo}
        onOpenMcpDrawer={() => setMcpDrawerOpen(true)}
        onOpenThemeStudio={() => setThemeModalOpen(true)}
        onOpenGuide={() => setGuideModalOpen(true)}
        trackerCount={trackers.length}
        entityCount={entities.filter((e) => e.isActive).length}
      />

      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {loading ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="weft-card p-6 max-w-md text-center space-y-1.5">
              <div className="font-display text-[15px] font-semibold text-ink">
                Initialising Weft Workspace…
              </div>
              <p className="text-[12.5px] text-ink-muted">
                Connecting to DuckDB &amp; embedded MCP bridge.
              </p>
            </div>
          </div>
        ) : loadError && trackers.length === 0 ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-xl w-full p-6 weft-card space-y-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-danger shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h1 className="font-display text-[15px] font-semibold text-ink">
                    Weft Backend Unreachable
                  </h1>
                  <p className="text-[12.5px] text-ink-secondary font-mono">{loadError}</p>
                  <p className="text-[12px] text-ink-muted">
                    Ensure the local Weft server is listening on <code className="font-mono">http://127.0.0.1:8788</code> or launch inside the Tauri desktop shell.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void loadWorkspace();
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded bg-accent text-surface text-[12.5px] font-semibold hover:opacity-90"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Connection</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {activeMode === 'trackers' && (
              <TrackersWorkspace
                trackers={trackers}
                fieldsByTracker={fieldsByTracker}
                presetsByTracker={presetsByTracker}
                entities={entities}
                selectedSlug={selectedSlug}
                onSelectSlug={setSelectedSlug}
                operator={operator}
                onRecordCountDelta={handleRecordCountDelta}
                onOpenBuilder={() => setActiveMode('builder')}
                onLoadDemo={async () => {
                  await weftApi.loadDemoWorkspace();
                  await loadWorkspace();
                }}
              />
            )}

            {activeMode === 'entities' && (
              <EntitiesWorkspace
                entities={entities}
                trackers={trackers}
                fieldsByTracker={fieldsByTracker}
                onEntityCreated={(created) => setEntities((prev) => [...prev, created])}
                onEntityUpdated={(updated) =>
                  setEntities((prev) =>
                    prev.map((e) => (e.entityId === updated.entityId ? updated : e)),
                  )
                }
                onEntityDeleted={(entityId) =>
                  setEntities((prev) => prev.filter((e) => e.entityId !== entityId))
                }
                onJumpToTracker={(slug) => {
                  setSelectedSlug(slug);
                  setActiveMode('trackers');
                }}
              />
            )}

            {activeMode === 'builder' && (
              <BuilderWorkspace
                trackers={trackers}
                fieldsByTracker={fieldsByTracker}
                presetsByTracker={presetsByTracker}
                operator={operator}
                onWorkspaceChanged={loadWorkspace}
              />
            )}

            {activeMode === 'audit' && <AuditWorkspace trackers={trackers} />}
          </>
        )}
      </main>

      <ThemeStudioModal open={themeModalOpen} onClose={() => setThemeModalOpen(false)} />
      <WeftGuideModal
        open={guideModalOpen}
        onClose={() => setGuideModalOpen(false)}
        onNavigate={setActiveMode}
      />
      <McpInspectorDrawer
        open={mcpDrawerOpen}
        onClose={() => setMcpDrawerOpen(false)}
        serverInfo={serverInfo}
        onServerInfoUpdate={setServerInfo}
      />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <WeftShell />
    </ThemeProvider>
  );
};

export default App;
