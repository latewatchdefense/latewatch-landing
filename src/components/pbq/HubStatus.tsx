import { useEffect } from 'preact/hooks';
import { readBest } from '../../lib/pbq/storage';

type Props = {
  slugs: string[];
};

export default function HubStatus({ slugs }: Props) {
  useEffect(() => {
    for (const slug of slugs) {
      const node = document.querySelector<HTMLElement>(`[data-pbq-status="${slug}"]`);
      if (!node) continue;
      const record = readBest(slug);
      node.textContent = record ? `Best: ${record.best}%` : 'Not Started';
    }
  }, [slugs]);

  return <span className="visually-hidden">Saved scores load from this browser only.</span>;
}
