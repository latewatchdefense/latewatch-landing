import { formatPoints } from '../../lib/clock';
import type { DomainScore } from '../../lib/pbq/types';

type Props = {
  rows: DomainScore[];
  prefix?: string;
};

export default function DomainBars({ rows, prefix = 'drill-domain' }: Props) {
  if (rows.length === 0) return null;
  return (
    <ul class="domain-list" data-testid="domain-breakdown">
      {rows.map((row) => {
        const weak = row.percent < 75;
        const number = row.id.slice(1);
        return (
          <li key={row.id} className={weak ? 'is-weak' : undefined} data-testid={`${prefix}-${number}`}>
            <div class="domain-label">
              <span>
                Domain {number}. {row.name}
              </span>
              <span>
                {row.percent}% ({formatPoints(row.earned)}/{formatPoints(row.possible)})
                {weak ? ' · Study next' : ''}
              </span>
            </div>
            <progress className={weak ? 'is-weak' : undefined} value={row.percent} max={100}>
              {row.percent}%
            </progress>
          </li>
        );
      })}
    </ul>
  );
}
