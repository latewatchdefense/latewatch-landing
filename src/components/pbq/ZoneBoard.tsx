import { useState } from 'preact/hooks';
import { pickId } from '../../lib/pbq/grade';
import type { Answers, GradeItem, ZonePart } from '../../lib/pbq/types';
import Feedback from './Feedback';

type Props = {
  part: ZonePart;
  answers: Answers;
  onAnswers: (next: Answers) => void;
  reveal: boolean;
  byId: Map<string, GradeItem>;
};

export default function ZoneBoard({ part, answers, onAnswers, reveal, byId }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState('No appliance selected.');

  function place(itemId: string, zoneId: string) {
    const zone = part.zones.find((entry) => entry.id === zoneId);
    const item = part.items.find((entry) => entry.id === itemId);
    onAnswers({
      ...answers,
      pick: { ...answers.pick, [pickId(part.id, itemId)]: zoneId },
    });
    setSelected(null);
    setNote(`${item?.label ?? 'Appliance'} placed in ${zone?.label ?? 'zone'}.`);
  }

  function onDragStart(event: DragEvent, itemId: string) {
    event.dataTransfer?.setData('text/plain', itemId);
    event.dataTransfer?.setData('application/x-pbq-item', itemId);
    setSelected(itemId);
  }

  return (
    <section className="part" aria-labelledby={`${part.id}-title`}>
      <h3 id={`${part.id}-title`}>{part.title}</h3>
      <p>{part.instructions}</p>
      <p className="hint">
        Drag an appliance onto a zone, or select it and then select the zone. Keyboard: Enter picks up
        the focused appliance, Tab moves to a zone, Enter drops it there.
      </p>
      <p className="visually-hidden" aria-live="polite">
        {note}
      </p>
      <div className="zone-layout">
        <div className="palette" aria-label="Appliances">
          {part.items.map((item) => {
            const placed = answers.pick[pickId(part.id, item.id)] ?? '';
            const zone = part.zones.find((entry) => entry.id === placed);
            const result = reveal ? byId.get(pickId(part.id, item.id)) : undefined;
            return (
              <button
                key={item.id}
                type="button"
                className={result ? `chip ${result.ok ? 'is-correct' : 'is-wrong'}` : 'chip'}
                draggable
                aria-pressed={selected === item.id}
                onClick={() => {
                  setSelected(item.id);
                  setNote(`${item.label} selected. Choose a zone.`);
                }}
                onDragStart={(event) => onDragStart(event as unknown as DragEvent, item.id)}
              >
                <strong>{item.label}</strong>
                <span>{item.detail}</span>
                <span className="chip-meta">{zone ? zone.label : 'Not placed'}</span>
              </button>
            );
          })}
        </div>
        <div className="diagram">
          {part.zones.map((zone) => {
            const sitting = part.items.filter((item) => answers.pick[pickId(part.id, item.id)] === zone.id);
            return (
              <div
                key={zone.id}
                className={selected ? 'zone is-armed' : 'zone'}
                role="group"
                tabIndex={0}
                aria-label={`${zone.label}. ${zone.detail}`}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const native = event as unknown as DragEvent;
                  const itemId = native.dataTransfer?.getData('text/plain') || selected;
                  if (itemId) place(itemId, zone.id);
                }}
                onClick={() => {
                  if (selected) place(selected, zone.id);
                }}
                onKeyDown={(event) => {
                  if ((event.key === 'Enter' || event.key === ' ') && selected) {
                    event.preventDefault();
                    place(selected, zone.id);
                  }
                }}
              >
                <p className="zone-label">{zone.label}</p>
                <p className="zone-detail">{zone.detail}</p>
                {sitting.length > 0 && (
                  <ul className="zone-items">
                    {sitting.map((item) => (
                      <li key={item.id}>{item.label}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {reveal &&
        part.items.map((item) => <Feedback key={item.id} item={byId.get(pickId(part.id, item.id))} />)}
    </section>
  );
}
