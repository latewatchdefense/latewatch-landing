import { validateDrill } from './grade';
import type { Drill } from './types';

const modules = import.meta.glob('../../data/pbqs/pbq-*.json', { eager: true });

function unwrap(mod: unknown): Drill {
  if (mod && typeof mod === 'object' && 'default' in mod) {
    return (mod as { default: Drill }).default;
  }
  return mod as Drill;
}

export function loadDrills(): Drill[] {
  const drills = Object.values(modules).map((mod) => {
    const drill = unwrap(mod);
    validateDrill(drill);
    return drill;
  });
  drills.sort((left, right) => left.slug.localeCompare(right.slug));
  if (drills.length === 0) {
    throw new Error('src/data/pbqs needs at least one pbq-*.json file');
  }
  const slugs = new Set<string>();
  for (const drill of drills) {
    if (slugs.has(drill.slug)) throw new Error(`Duplicate drill slug ${drill.slug}`);
    slugs.add(drill.slug);
  }
  return drills;
}

export function drillBySlug(slug: string): Drill | undefined {
  return loadDrills().find((drill) => drill.slug === slug);
}
