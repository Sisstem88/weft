import type {
  CsvExportResponse,
  EntityTimelineResponse,
  ImportCommitRequest,
  ImportCommitResponse,
  ImportPreviewResponse,
  ListAuditResponse,
  ListRecordsResponse,
  McpActivityLog,
  ReadonlyQueryResponse,
  ServerInfo,
  SharedEntity,
  StageParallaxResponse,
  TrackerMutationResponse,
  TrackerRecord,
  CreateTrackerRequest,
  UpdateTrackerRequest,
  WorkspaceBootstrap,
  DeleteTrackerResponse,
  DeleteEntityResponse,
  WorkspaceBackupBundle,
  WorkspaceRestoreResponse,
} from '../types/weft';

export class WeftApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'WeftApiError';
    this.status = status;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const DEFAULT_HTTP_BASE = 'http://127.0.0.1:8788';

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_WEFT_API_URL as string | undefined;
  return (configured && configured.trim().length > 0 ? configured : DEFAULT_HTTP_BASE).replace(/\/+$/, '');
}

async function tauriInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<T>(command, args);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new WeftApiError(message);
  }
}

async function httpRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    throw new WeftApiError(
      err instanceof Error ? `Connection error: ${err.message}` : 'Connection error',
    );
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!response.ok) {
    let errorMsg = `HTTP ${response.status}`;
    if (contentType.includes('application/json')) {
      try {
        const body = (await response.json()) as { error?: string };
        if (body.error) errorMsg = body.error;
      } catch {
        // Fallback to status text
      }
    } else {
      const text = await response.text().catch(() => '');
      if (text) errorMsg = text;
    }
    throw new WeftApiError(errorMsg, response.status);
  }

  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }
  return (await response.text()) as unknown as T;
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== '') {
      sp.set(key, String(val));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export const weftApi = {
  getServerInfo(): Promise<ServerInfo> {
    if (isTauriRuntime()) {
      return tauriInvoke<ServerInfo>('weft_get_server_info');
    }
    return httpRequest<ServerInfo>('/api/health');
  },

  getWorkspace(): Promise<WorkspaceBootstrap> {
    if (isTauriRuntime()) {
      return tauriInvoke<WorkspaceBootstrap>('weft_get_workspace');
    }
    return httpRequest<WorkspaceBootstrap>('/api/workspace');
  },

  createTracker(payload: CreateTrackerRequest): Promise<TrackerMutationResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<TrackerMutationResponse>('weft_create_tracker', { ...payload });
    }
    return httpRequest<TrackerMutationResponse>('/api/trackers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTracker(slug: string, payload: UpdateTrackerRequest): Promise<TrackerMutationResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<TrackerMutationResponse>('weft_update_tracker', { slug, ...payload });
    }
    return httpRequest<TrackerMutationResponse>(`/api/trackers/${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  listRecords(
    slug: string,
    opts?: { q?: string; limit?: number; offset?: number; includeDeleted?: boolean },
  ): Promise<ListRecordsResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<ListRecordsResponse>('weft_list_records', {
        slug,
        q: opts?.q,
        limit: opts?.limit,
        offset: opts?.offset,
        includeDeleted: opts?.includeDeleted,
      });
    }
    const qs = buildQuery({
      q: opts?.q,
      limit: opts?.limit ?? 100,
      offset: opts?.offset ?? 0,
      includeDeleted: opts?.includeDeleted ?? false,
    });
    return httpRequest<ListRecordsResponse>(`/api/trackers/${encodeURIComponent(slug)}/records${qs}`);
  },

  createRecord(
    slug: string,
    data: Record<string, unknown>,
    createdBy: string,
  ): Promise<TrackerRecord> {
    if (isTauriRuntime()) {
      return tauriInvoke<TrackerRecord>('weft_create_record', { slug, data, createdBy });
    }
    return httpRequest<TrackerRecord>(`/api/trackers/${encodeURIComponent(slug)}/records`, {
      method: 'POST',
      body: JSON.stringify({ data, createdBy }),
    });
  },

  updateRecord(
    recordId: string,
    data: Record<string, unknown>,
    changedBy: string,
  ): Promise<TrackerRecord> {
    if (isTauriRuntime()) {
      return tauriInvoke<TrackerRecord>('weft_update_record', { recordId, data, changedBy });
    }
    return httpRequest<TrackerRecord>(`/api/records/${encodeURIComponent(recordId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ data, changedBy }),
    });
  },

  deleteRecord(
    recordId: string,
    changedBy: string,
  ): Promise<{ ok: boolean; recordId: string }> {
    if (isTauriRuntime()) {
      return tauriInvoke<{ ok: boolean; recordId: string }>('weft_delete_record', {
        recordId,
        changedBy,
      });
    }
    return httpRequest<{ ok: boolean; recordId: string }>(
      `/api/records/${encodeURIComponent(recordId)}`,
      {
        method: 'DELETE',
        body: JSON.stringify({ changedBy }),
      },
    );
  },

  restoreRecord(recordId: string, changedBy: string): Promise<TrackerRecord> {
    if (isTauriRuntime()) {
      return tauriInvoke<TrackerRecord>('weft_restore_record', { recordId, changedBy });
    }
    return httpRequest<TrackerRecord>(
      `/api/records/${encodeURIComponent(recordId)}/restore`,
      {
        method: 'POST',
        body: JSON.stringify({ changedBy }),
      },
    );
  },

  listEntities(opts?: {
    entityType?: string;
    q?: string;
    includeInactive?: boolean;
  }): Promise<SharedEntity[]> {
    if (isTauriRuntime()) {
      return tauriInvoke<SharedEntity[]>('weft_list_entities', {
        entityType: opts?.entityType,
        q: opts?.q,
        includeInactive: opts?.includeInactive,
      });
    }
    const qs = buildQuery({
      entityType: opts?.entityType,
      q: opts?.q,
      includeInactive: opts?.includeInactive ?? true,
    });
    return httpRequest<SharedEntity[]>(`/api/entities${qs}`);
  },

  createEntity(payload: {
    entityType: string;
    displayName: string;
    meta?: Record<string, unknown>;
    isActive?: boolean;
  }): Promise<SharedEntity> {
    if (isTauriRuntime()) {
      return tauriInvoke<SharedEntity>('weft_create_entity', payload);
    }
    return httpRequest<SharedEntity>('/api/entities', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateEntity(
    entityId: string,
    payload: {
      displayName?: string;
      entityType?: string;
      meta?: Record<string, unknown>;
      isActive?: boolean;
    },
  ): Promise<SharedEntity> {
    if (isTauriRuntime()) {
      return tauriInvoke<SharedEntity>('weft_update_entity', { entityId, ...payload });
    }
    return httpRequest<SharedEntity>(`/api/entities/${encodeURIComponent(entityId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getEntityTimeline(entityId: string): Promise<EntityTimelineResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<EntityTimelineResponse>('weft_get_entity_timeline', { entityId });
    }
    return httpRequest<EntityTimelineResponse>(
      `/api/entities/${encodeURIComponent(entityId)}/timeline`,
    );
  },

  listAudit(opts?: {
    trackerId?: string;
    recordId?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }): Promise<ListAuditResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<ListAuditResponse>('weft_list_audit', {
        trackerId: opts?.trackerId,
        recordId: opts?.recordId,
        action: opts?.action,
        limit: opts?.limit,
        offset: opts?.offset,
      });
    }
    const qs = buildQuery({
      trackerId: opts?.trackerId,
      recordId: opts?.recordId,
      action: opts?.action,
      limit: opts?.limit ?? 100,
      offset: opts?.offset ?? 0,
    });
    return httpRequest<ListAuditResponse>(`/api/audit${qs}`);
  },

  getMcpLogs(): Promise<McpActivityLog[]> {
    if (isTauriRuntime()) {
      return tauriInvoke<McpActivityLog[]>('weft_get_mcp_logs');
    }
    return httpRequest<McpActivityLog[]>('/api/mcp/logs');
  },

  queryReadonly(sql: string): Promise<ReadonlyQueryResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<ReadonlyQueryResponse>('weft_query_readonly', { sql });
    }
    return httpRequest<ReadonlyQueryResponse>('/api/query', {
      method: 'POST',
      body: JSON.stringify({ sql }),
    });
  },

  stageParallax(sql: string, name: string): Promise<StageParallaxResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<StageParallaxResponse>('weft_stage_parallax', { sql, name });
    }
    return httpRequest<StageParallaxResponse>('/api/stage-parallax', {
      method: 'POST',
      body: JSON.stringify({ sql, name }),
    });
  },

  importPreview(filename: string, contentBase64: string): Promise<ImportPreviewResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<ImportPreviewResponse>('weft_import_preview', {
        filename,
        contentBase64,
      });
    }
    return httpRequest<ImportPreviewResponse>('/api/import/preview', {
      method: 'POST',
      body: JSON.stringify({ filename, contentBase64 }),
    });
  },

  importCommit(payload: ImportCommitRequest): Promise<ImportCommitResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<ImportCommitResponse>('weft_import_commit', { ...payload });
    }
    return httpRequest<ImportCommitResponse>('/api/import/commit', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async exportCsv(slug: string): Promise<CsvExportResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<CsvExportResponse>('weft_export_csv', { slug, format: 'csv' });
    }
    const res = await httpRequest<CsvExportResponse | string>(
      `/api/trackers/${encodeURIComponent(slug)}/export?format=csv`,
    );
    if (typeof res === 'string') {
      return { filename: `${slug}.csv`, csv: res };
    }
    return res;
  },

  deleteTracker(slug: string): Promise<DeleteTrackerResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<DeleteTrackerResponse>('weft_delete_tracker', { slug });
    }
    return httpRequest<DeleteTrackerResponse>(
      `/api/trackers/${encodeURIComponent(slug)}`,
      { method: 'DELETE' },
    );
  },

  deleteField(slug: string, fieldKey: string): Promise<TrackerMutationResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<TrackerMutationResponse>('weft_delete_field', { slug, fieldKey });
    }
    return httpRequest<TrackerMutationResponse>(
      `/api/trackers/${encodeURIComponent(slug)}/fields/${encodeURIComponent(fieldKey)}`,
      { method: 'DELETE' },
    );
  },

  deleteEntity(entityId: string): Promise<DeleteEntityResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<DeleteEntityResponse>('weft_delete_entity', { entityId });
    }
    return httpRequest<DeleteEntityResponse>(
      `/api/entities/${encodeURIComponent(entityId)}`,
      { method: 'DELETE' },
    );
  },

  loadDemoWorkspace(): Promise<WorkspaceBootstrap> {
    if (isTauriRuntime()) {
      return tauriInvoke<WorkspaceBootstrap>('weft_load_demo_workspace');
    }
    return httpRequest<WorkspaceBootstrap>('/api/workspace/demo', { method: 'POST' });
  },

  resetWorkspace(): Promise<WorkspaceBootstrap> {
    if (isTauriRuntime()) {
      return tauriInvoke<WorkspaceBootstrap>('weft_reset_workspace');
    }
    return httpRequest<WorkspaceBootstrap>('/api/workspace/reset', { method: 'POST' });
  },

  exportWorkspaceBundle(): Promise<WorkspaceBackupBundle> {
    if (isTauriRuntime()) {
      return tauriInvoke<WorkspaceBackupBundle>('weft_export_workspace_bundle');
    }
    return httpRequest<WorkspaceBackupBundle>('/api/workspace/backup');
  },

  importWorkspaceBundle(bundle: WorkspaceBackupBundle): Promise<WorkspaceRestoreResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke<WorkspaceRestoreResponse>('weft_import_workspace_bundle', { bundle });
    }
    return httpRequest<WorkspaceRestoreResponse>('/api/workspace/restore', {
      method: 'POST',
      body: JSON.stringify(bundle),
    });
  },
};
