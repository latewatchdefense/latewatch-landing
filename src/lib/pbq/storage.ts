const PREFIX = 'lwd-pbq-best:';

export type BestRecord = {
  best: number;
  completed: true;
};

export function bestKey(slug: string): string {
  return `${PREFIX}${slug}`;
}

export function readBest(slug: string): BestRecord | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(bestKey(slug));
    if (!raw) return null;
    const data = JSON.parse(raw) as { best?: unknown };
    if (typeof data.best !== 'number' || !Number.isFinite(data.best)) return null;
    return { best: Math.round(data.best), completed: true };
  } catch {
    return null;
  }
}

export function writeBest(slug: string, percent: number): BestRecord {
  const prior = readBest(slug);
  const best = Math.max(prior?.best ?? 0, Math.max(0, Math.round(percent)));
  const record: BestRecord = { best, completed: true };
  localStorage.setItem(bestKey(slug), JSON.stringify(record));
  return record;
}
