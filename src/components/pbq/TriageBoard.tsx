import { useMemo, useState } from 'preact/hooks';
import { pickId } from '../../lib/pbq/grade';
import type { Answers, GradeItem, TriagePart } from '../../lib/pbq/types';
import Feedback from './Feedback';

type Props = {
  part: TriagePart;
  answers: Answers;
  onAnswers: (next: Answers) => void;
  reveal: boolean;
  byId: Map<string, GradeItem>;
};

export default function TriageBoard({ part, answers, onAnswers, reveal, byId }: Props) {
  const tags = useMemo(() => ['All', ...Array.from(new Set(part.evidence.map((row) => row.tag)))], [part.evidence]);
  const [tag, setTag] = useState('All');
  const [openId, setOpenId] = useState<string | null>(null);
  const visible = part.evidence.filter((row) => tag === 'All' || row.tag === tag);

  function choose(promptId: string, value: string) {
    const id = pickId(part.id, 'prompt', promptId);
    onAnswers({ ...answers, pick: { ...answers.pick, [id]: value } });
  }

  return (
    <section className="part" aria-labelledby={`${part.id}-title`}>
      <h3 id={`${part.id}-title`}>{part.title}</h3>
      <p>{part.instructions}</p>
      <div className="filters" role="toolbar" aria-label="Evidence filters">
        {tags.map((entry) => (
          <button key={entry} type="button" aria-pressed={tag === entry} onClick={() => setTag(entry)}>
            {entry}
          </button>
        ))}
      </div>
      <ul className="evidence-list">
        {visible.map((row) => (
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
      <div className="prompt-list">
        {part.prompts.map((prompt) => {
          const id = pickId(part.id, 'prompt', prompt.id);
          const result = reveal ? byId.get(id) : undefined;
          return (
            <div key={prompt.id} className={result ? (result.ok ? 'prompt is-correct' : 'prompt is-wrong') : 'prompt'}>
              <label>
                <span>{prompt.label}</span>
                <select
                  value={answers.pick[id] ?? ''}
                  onChange={(event) => choose(prompt.id, (event.target as HTMLSelectElement).value)}
                >
                  <option value="">Choose</option>
                  {prompt.options.map((option) => (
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
      </div>
    </section>
  );
}
