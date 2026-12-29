import { describe, it, expect } from 'vitest';
import appSrc from '../App.tsx?raw';
import navSrc from '../components/TopNavBar.tsx?raw';
import tauriConf from '../../src-tauri/tauri.conf.json?raw';
import { TRACKER_STARTER_TEMPLATES } from './templates';

describe('Starter Templates & Release Hygiene', () => {
  it('provides 5 unique starter templates that weave through shared entities', () => {
    expect(TRACKER_STARTER_TEMPLATES).toHaveLength(5);
    const slugs = new Set(TRACKER_STARTER_TEMPLATES.map((t) => t.slug));
    expect(slugs.size).toBe(5);

    const entityUsage = new Map<string, number>();
    for (const tpl of TRACKER_STARTER_TEMPLATES) {
      expect(tpl.fields.length).toBeGreaterThanOrEqual(4);
      const declaredRefs = tpl.fields
        .filter((f) => f.fieldType === 'entity_ref')
        .map((f) => f.config?.entityType);
      for (const shared of tpl.sharedEntities) {
        expect(declaredRefs).toContain(shared);
        entityUsage.set(shared, (entityUsage.get(shared) ?? 0) + 1);
      }
    }

    // Core shared entities should weave across at least 2 templates
    expect(entityUsage.get('product')).toBeGreaterThanOrEqual(2);
    expect(entityUsage.get('customer')).toBeGreaterThanOrEqual(2);
    expect(entityUsage.get('staff')).toBeGreaterThanOrEqual(2);
  });

  it('uses neutral operator defaults and npm commands in Tauri config', () => {
    expect(appSrc).not.toContain("'james'");
    expect(navSrc).not.toContain("'james'");
    expect(navSrc).not.toContain("'alex.mercer'");
    expect(tauriConf).not.toContain('pnpm ');
    expect(tauriConf).toContain('npm run build');
  });
});
