import { describe, it, expect } from 'vitest';
import { buildWeaveGraph } from './WeaveMapView';
import type { SharedEntity, Tracker, TrackerField } from '../types/weft';

const makeTracker = (trackerId: string, slug: string, name: string, recordCount: number): Tracker => ({
  trackerId,
  slug,
  name,
  description: null,
  status: 'active',
  viewSql: `CREATE VIEW v_${slug} AS SELECT 1`,
  recordCount,
  createdAt: '2026-01-01T00:00:00Z',
});

const makeEntityField = (
  fieldId: string,
  trackerId: string,
  fieldKey: string,
  label: string,
  entityType: string,
): TrackerField => ({
  fieldId,
  trackerId,
  fieldKey,
  label,
  fieldType: 'entity_ref',
  inputStyle: 'combobox',
  config: { entityType },
  isRequired: true,
  sortOrder: 0,
});

describe('buildWeaveGraph', () => {
  it('weaves trackers that share entity_ref types into edges and counts', () => {
    const trackers = [
      makeTracker('t1', 'sales_log', 'Sales Log', 12),
      makeTracker('t2', 'rma_tracker', 'RMA Tracker', 4),
    ];
    const fieldsByTracker: Record<string, TrackerField[]> = {
      t1: [
        makeEntityField('f1', 't1', 'customer', 'Customer', 'customer'),
        makeEntityField('f2', 't1', 'product', 'Product', 'product'),
      ],
      t2: [
        makeEntityField('f3', 't2', 'customer', 'Customer', 'customer'),
        makeEntityField('f4', 't2', 'product', 'Product', 'product'),
        makeEntityField('f5', 't2', 'handler', 'Handled By', 'staff'),
      ],
    };
    const entities: SharedEntity[] = [
      {
        entityId: 'e1',
        entityType: 'customer',
        displayName: 'Northwind Lab',
        meta: {},
        isActive: true,
      },
      {
        entityId: 'e2',
        entityType: 'product',
        displayName: 'Sensor Node v2',
        meta: {},
        isActive: true,
      },
    ];

    const graph = buildWeaveGraph(trackers, fieldsByTracker, entities);
    expect(graph.trackers).toHaveLength(2);
    expect(graph.edges).toHaveLength(5);

    const customerType = graph.entityTypes.find((et) => et.type === 'customer');
    const staffType = graph.entityTypes.find((et) => et.type === 'staff');
    expect(customerType).toEqual({ type: 'customer', entityCount: 1, linkedTrackers: 2 });
    expect(staffType).toEqual({ type: 'staff', entityCount: 0, linkedTrackers: 1 });
  });

  it('handles an empty blank-slate workspace cleanly', () => {
    const graph = buildWeaveGraph([], {}, []);
    expect(graph.trackers).toEqual([]);
    expect(graph.entityTypes).toEqual([]);
    expect(graph.edges).toEqual([]);
  });
});
