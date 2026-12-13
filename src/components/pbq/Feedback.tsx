import type { GradeItem } from '../../lib/pbq/types';

type Props = {
  item: GradeItem | undefined;
};

export default function Feedback({ item }: Props) {
  if (!item) return null;
  return (
    <div className={item.ok ? 'explain is-correct' : 'explain is-wrong'} id={`${item.id}-why`}>
      <p>
        <strong>{item.ok ? 'Correct.' : 'Not quite.'}</strong> Your answer: {item.given}. Expected: {item.expected}.
      </p>
      <p>
        <strong>Why.</strong> {item.why}
      </p>
      <p className="trap">
        <strong>Don't Be Dave:</strong> {item.trap}
      </p>
    </div>
  );
}
