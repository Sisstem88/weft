import React, { useMemo } from 'react';
import { Link2, Layers, Users } from 'lucide-react';
import type { SharedEntity, Tracker, TrackerField } from '../types/weft';

export interface WeaveEdge {
  trackerSlug: string;
  trackerName: string;
  entityType: string;
  fieldLabel: string;
}

export interface WeaveGraphData {
  trackers: Array<{ slug: string; name: string; recordCount: number; linkCount: number }>;
  entityTypes: Array<{ type: string; entityCount: number; linkedTrackers: number }>;
  edges: WeaveEdge[];
}

export function buildWeaveGraph(
  trackers: Tracker[],
  fieldsByTracker: Record<string, TrackerField[]>,
  entities: SharedEntity[],
): WeaveGraphData {
  const edges: WeaveEdge[] = [];
  const typeSet = new Set<string>();

  for (const e of entities) {
    if (e.entityType) typeSet.add(e.entityType);
  }

  const trackerNodes = trackers.map((t) => {
    const fields = fieldsByTracker[t.trackerId] ?? [];
    let linkCount = 0;
    for (const f of fields) {
      if (f.fieldType === 'entity_ref' && f.config?.entityType) {
        const cleanType = f.config.entityType.trim().toLowerCase();
        if (cleanType) {
          typeSet.add(cleanType);
          edges.push({
            trackerSlug: t.slug,
            trackerName: t.name,
            entityType: cleanType,
            fieldLabel: f.label,
          });
          linkCount++;
        }
      }
    }
    return {
      slug: t.slug,
      name: t.name,
      recordCount: t.recordCount,
      linkCount,
    };
  });

  const entityTypes = Array.from(typeSet)
    .sort()
    .map((type) => {
      const entityCount = entities.filter((e) => e.entityType === type).length;
      const linkedTrackers = new Set(
        edges.filter((ed) => ed.entityType === type).map((ed) => ed.trackerSlug),
      ).size;
      return { type, entityCount, linkedTrackers };
    });

  return { trackers: trackerNodes, entityTypes, edges };
}

interface WeaveMapViewProps {
  trackers: Tracker[];
  fieldsByTracker: Record<string, TrackerField[]>;
  entities: SharedEntity[];
  onJumpToTracker: (slug: string) => void;
  onSelectEntityType: (entityType: string) => void;
}

const STRAND_VARS = [
  'var(--logo-strand-1, var(--accent-primary))',
  'var(--logo-strand-2, var(--accent-secondary))',
  'var(--logo-strand-3, var(--tone-positive))',
  'var(--logo-strand-4, var(--tone-warning))',
];

export const WeaveMapView: React.FC<WeaveMapViewProps> = ({
  trackers,
  fieldsByTracker,
  entities,
  onJumpToTracker,
  onSelectEntityType,
}) => {
  const graph = useMemo(
    () => buildWeaveGraph(trackers, fieldsByTracker, entities),
    [trackers, fieldsByTracker, entities],
  );

  if (graph.trackers.length === 0 && graph.entityTypes.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="max-w-md text-center space-y-2 p-6 rounded-lg border border-dashed border-hairline bg-surface">
          <Link2 className="w-6 h-6 text-accent mx-auto" />
          <h3 className="font-display text-[14px] font-semibold text-ink">
            Your Weave Map Is Ready
          </h3>
          <p className="text-[12px] text-ink-muted leading-relaxed">
            Create two or more trackers in <strong>Builder</strong> that share a{' '}
            <code className="font-mono text-ink-secondary">Shared Directory Link</code> field (like{' '}
            <code className="font-mono">staff</code> or <code className="font-mono">product</code>)
            to see how they weave together here.
          </p>
        </div>
      </div>
    );
  }

  const rowHeight = 76;
  const topPad = 48;
  const maxRows = Math.max(graph.trackers.length, graph.entityTypes.length, 1);
  const svgHeight = Math.max(260, topPad + maxRows * rowHeight + 32);
  const svgWidth = 860;
  const leftX = 32;
  const nodeW = 240;
  const nodeH = 54;
  const rightX = svgWidth - nodeW - 32;

  const trackerY = new Map<string, number>();
  graph.trackers.forEach((t, idx) => {
    trackerY.set(t.slug, topPad + idx * rowHeight + nodeH / 2);
  });

  const entityY = new Map<string, number>();
  graph.entityTypes.forEach((et, idx) => {
    entityY.set(et.type, topPad + idx * rowHeight + nodeH / 2);
  });

  return (
    <div className="flex-1 min-h-0 overflow-auto p-5 bg-canvas">
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-[14.5px] font-semibold text-ink">
              Tracker Weave Map
            </h2>
            <p className="text-[12px] text-ink-muted">
              Click any tracker on the left to open its records, or any shared directory on the right to filter entities.
            </p>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px] text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-accent" />
              {graph.trackers.length} Trackers
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-accent" />
              {graph.entityTypes.length} Shared Types
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-accent" />
              {graph.edges.length} Links
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-hairline bg-surface p-3 overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full min-w-[680px] h-auto select-none"
            role="img"
            aria-label="Visual weave map of trackers and shared entity types"
          >
            {/* Column Headers */}
            <text
              x={leftX}
              y={24}
              fill="var(--ink-muted)"
              fontSize="10.5"
              fontFamily="var(--font-mono)"
              letterSpacing="0.08em"
            >
              TRACKERS
            </text>
            <text
              x={rightX}
              y={24}
              fill="var(--ink-muted)"
              fontSize="10.5"
              fontFamily="var(--font-mono)"
              letterSpacing="0.08em"
            >
              SHARED ENTITY DIRECTORIES
            </text>

            {/* Curved Weave Strands */}
            {graph.edges.map((edge, idx) => {
              const y1 = trackerY.get(edge.trackerSlug) ?? topPad;
              const y2 = entityY.get(edge.entityType) ?? topPad;
              const x1 = leftX + nodeW;
              const x2 = rightX;
              const midX = (x1 + x2) / 2;
              const colour = STRAND_VARS[idx % STRAND_VARS.length];
              return (
                <g key={`${edge.trackerSlug}-${edge.entityType}-${edge.fieldLabel}-${idx}`}>
                  <path
                    d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={colour}
                    strokeWidth="2.5"
                    strokeOpacity="0.8"
                  />
                  <circle cx={x1} cy={y1} r="3.5" fill={colour} />
                  <circle cx={x2} cy={y2} r="3.5" fill={colour} />
                </g>
              );
            })}

            {/* Left Column: Trackers */}
            {graph.trackers.map((t, idx) => {
              const y = topPad + idx * rowHeight;
              return (
                <g
                  key={t.slug}
                  transform={`translate(${leftX}, ${y})`}
                  onClick={() => onJumpToTracker(t.slug)}
                  className="cursor-pointer group"
                >
                  <rect
                    width={nodeW}
                    height={nodeH}
                    rx="7"
                    fill="var(--bg-canvas)"
                    stroke="var(--border-strong)"
                    strokeWidth="1.2"
                  />
                  <text
                    x="12"
                    y="22"
                    fill="var(--ink-primary)"
                    fontSize="12.5"
                    fontWeight="600"
                    fontFamily="var(--font-sans)"
                  >
                    {t.name.length > 26 ? `${t.name.slice(0, 25)}…` : t.name}
                  </text>
                  <text
                    x="12"
                    y="40"
                    fill="var(--ink-muted)"
                    fontSize="10.5"
                    fontFamily="var(--font-mono)"
                  >
                    {t.recordCount} records · {t.linkCount} link{t.linkCount === 1 ? '' : 's'}
                  </text>
                </g>
              );
            })}

            {/* Right Column: Shared Entity Types */}
            {graph.entityTypes.map((et, idx) => {
              const y = topPad + idx * rowHeight;
              const isWoven = et.linkedTrackers >= 2;
              return (
                <g
                  key={et.type}
                  transform={`translate(${rightX}, ${y})`}
                  onClick={() => onSelectEntityType(et.type)}
                  className="cursor-pointer"
                >
                  <rect
                    width={nodeW}
                    height={nodeH}
                    rx="7"
                    fill="var(--bg-elev)"
                    stroke={isWoven ? 'var(--accent-primary)' : 'var(--border-strong)'}
                    strokeWidth={isWoven ? '1.8' : '1.2'}
                  />
                  <text
                    x="12"
                    y="22"
                    fill="var(--ink-primary)"
                    fontSize="12.5"
                    fontWeight="600"
                    fontFamily="var(--font-sans)"
                  >
                    {et.type.charAt(0).toUpperCase() + et.type.slice(1)}
                  </text>
                  <text
                    x="12"
                    y="40"
                    fill="var(--ink-muted)"
                    fontSize="10.5"
                    fontFamily="var(--font-mono)"
                  >
                    {et.entityCount} item{et.entityCount === 1 ? '' : 's'} · {et.linkedTrackers} tracker
                    {et.linkedTrackers === 1 ? '' : 's'}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
};
