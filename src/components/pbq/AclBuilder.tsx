import { useRef } from 'preact/hooks';
import { decidePacket, pickId } from '../../lib/pbq/grade';
import type { AclPart, Answers, GradeItem, Rule } from '../../lib/pbq/types';
import Feedback from './Feedback';

type Props = {
  part: AclPart;
  answers: Answers;
  onAnswers: (next: Answers) => void;
  reveal: boolean;
  byId: Map<string, GradeItem>;
};

const FIELDS = ['action', 'proto', 'source', 'destination', 'port'] as const;

export default function AclBuilder({ part, answers, onAnswers, reveal, byId }: Props) {
  const rules = answers.rules[part.id] ?? [];
  const dragFrom = useRef<number | null>(null);
  const seq = useRef(1);

  function commit(next: Rule[]) {
    onAnswers({ ...answers, rules: { ...answers.rules, [part.id]: next } });
  }

  function patch(ruleId: string, field: (typeof FIELDS)[number], value: string) {
    commit(rules.map((rule) => (rule.id === ruleId ? { ...rule, [field]: value } : rule)));
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= rules.length || from === to) return;
    const next = rules.slice();
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    commit(next);
  }

  function addRule() {
    seq.current += 1;
    commit([
      ...rules,
      {
        id: `added-${seq.current}`,
        action: part.fields.action[0] ?? 'ALLOW',
        proto: part.fields.proto[0] ?? 'TCP',
        source: part.fields.source[0] ?? 'ANY',
        destination: part.fields.destination[0] ?? 'ANY',
        port: part.fields.port[0] ?? 'ANY',
      },
    ]);
  }

  return (
    <section className="part" aria-labelledby={`${part.id}-title`}>
      <h3 id={`${part.id}-title`}>{part.title}</h3>
      <p>{part.instructions}</p>
      <p className="goal">{part.goal}</p>
      <p className="hint">
        Reorder rules by dragging a card or with Move up and Move down. The firewall stops at the first
        match. Anything left falls through to the implicit deny.
      </p>
      <ol className="rule-list">
        {rules.map((rule, index) => (
          <li
            key={rule.id}
            className="rule-card"
            draggable
            onDragStart={() => {
              dragFrom.current = index;
            }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              if (dragFrom.current === null) return;
              move(dragFrom.current, index);
              dragFrom.current = null;
            }}
          >
            <div className="rule-top">
              <span className="rule-index">Rule {index + 1}</span>
              <div className="rule-moves">
                <button type="button" onClick={() => move(index, index - 1)} disabled={index === 0}>
                  Move up
                </button>
                <button
                  type="button"
                  onClick={() => move(index, index + 1)}
                  disabled={index === rules.length - 1}
                >
                  Move down
                </button>
                <button type="button" onClick={() => commit(rules.filter((entry) => entry.id !== rule.id))}>
                  Remove
                </button>
              </div>
            </div>
            <div className="rule-fields">
              {FIELDS.map((field) => (
                <label key={field}>
                  <span>{field}</span>
                  <select
                    value={rule[field]}
                    aria-label={`Rule ${index + 1} ${field}`}
                    onChange={(event) => patch(rule.id, field, (event.target as HTMLSelectElement).value)}
                  >
                    {part.fields[field].map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className="lab-btn" onClick={addRule}>
        Add rule
      </button>
      <p className="implicit">Implicit deny: traffic that matches nothing is dropped. This row always stays last.</p>
      {reveal && (
        <ul className="case-list">
          {part.cases.map((packet) => {
            const result = byId.get(pickId(part.id, 'case', packet.id));
            const decision = decidePacket(rules, packet);
            return (
              <li key={packet.id} className={result?.ok ? 'is-correct' : 'is-wrong'}>
                <p>
                  <strong>{packet.label}.</strong> Firewall {decision}. Expected {packet.expect}.
                </p>
                <Feedback item={result} />
              </li>
            );
          })}
        </ul>
      )}
      <h4>Port and protocol builder</h4>
      <ul className="port-list">
        {part.portRows.map((row) => {
          const id = pickId(part.id, 'port', row.id);
          const result = reveal ? byId.get(id) : undefined;
          return (
            <li key={row.id} className={result ? (result.ok ? 'is-correct' : 'is-wrong') : undefined}>
              <p>
                <strong>{row.requirement}.</strong> {row.source} → {row.destination}
              </p>
              <label>
                <span>Port / protocol</span>
                <select
                  aria-label={row.requirement}
                  value={answers.pick[id] ?? ''}
                  onChange={(event) =>
                    onAnswers({
                      ...answers,
                      pick: { ...answers.pick, [id]: (event.target as HTMLSelectElement).value },
                    })
                  }
                >
                  <option value="">Choose</option>
                  {row.options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.text}
                    </option>
                  ))}
                </select>
              </label>
              {reveal && <Feedback item={result} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
