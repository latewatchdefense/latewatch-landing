import { useMemo, useState } from 'preact/hooks';
import { pickId } from '../../lib/pbq/grade';
import type { Answers, GradeItem, MatchPart } from '../../lib/pbq/types';
import Feedback from './Feedback';

type Props = {
  part: MatchPart;
  answers: Answers;
  onAnswers: (next: Answers) => void;
  reveal: boolean;
  byId: Map<string, GradeItem>;
};

export default function MatchBoard({ part, answers, onAnswers, reveal, byId }: Props) {
  const logs = part.logs ?? [];
  const tags = useMemo(() => ['All', ...Array.from(new Set(logs.map((row) => row.tag)))], [logs]);
  const [tag, setTag] = useState('All');
  const [openId, setOpenId] = useState<string | null>(null);

  function choose(rowId: string, fieldId: string, value: string) {
    const id = pickId(part.id, rowId, fieldId);
    onAnswers({ ...answers, pick: { ...answers.pick, [id]: value } });
  }

  return (
    <section className="part" aria-labelledby={`${part.id}-title`}>
      <h3 id={`${part.id}-title`}>{part.title}</h3>
      <p>{part.instructions}</p>
      {logs.length > 0 && (
        <>
          <div className="filters" role="toolbar" aria-label="Log filters">
            {tags.map((entry) => (
              <button key={entry} type="button" aria-pressed={tag === entry} onClick={() => setTag(entry)}>
                {entry}
              </button>
            ))}
          </div>
          <ul className="evidence-list">
            {logs
              .filter((row) => tag === 'All' || row.tag === tag)
              .map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className={openId === row.id ? 'log-line is-open' : 'log-line'}
                    aria-pressed={openId === row.id}
                    onClick={() => setOpenId(openId === row.id ? null : row.id)}
                  >
                    <span className="tag">{row.tag}</span>
                    <span>{row.text}</span>
                  </button>
                </li>
              ))}
          </ul>
        </>
      )}
      <div className="match-list">
        {part.rows.map((row) => (
          <article key={row.id} className="match-row">
            <header>
              <h4>{row.title}</h4>
              {row.subtitle && <p className="chip-meta">{row.subtitle}</p>}
            </header>
            {row.evidence && <p className="row-evidence">{row.evidence}</p>}
            {row.fields.map((field) => {
              const id = pickId(part.id, row.id, field.id);
              const result = reveal ? byId.get(id) : undefined;
              return (
                <div key={field.id} className={result ? (result.ok ? 'prompt is-correct' : 'prompt is-wrong') : 'prompt'}>
                  <label>
                    <span>
                      {field.label} for {row.title}
                    </span>
                    <select
                      aria-label={`${field.label} for ${row.title}`}
                      value={answers.pick[id] ?? ''}
                      onChange={(event) => choose(row.id, field.id, (event.target as HTMLSelectElement).value)}
                    >
                      <option value="">Choose</option>
                      {field.options.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.text}
                        </option>
                      ))}
                    </select>
                  </label>
                  {reveal && <Feedback item={result} />}
                </div>
              );
            })}
          </article>
        ))}
      </div>
    </section>
  );
}
