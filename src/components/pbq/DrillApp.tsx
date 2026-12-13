import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { formatClock } from '../../lib/clock';
import { gradeDrill, initialAnswers } from '../../lib/pbq/grade';
import { writeBest } from '../../lib/pbq/storage';
import type { Answers, Drill, GradeItem } from '../../lib/pbq/types';
import AclBuilder from './AclBuilder';
import DomainBars from './DomainBars';
import MatchBoard from './MatchBoard';
import TriageBoard from './TriageBoard';
import ZoneBoard from './ZoneBoard';

type Props = {
  drill: Drill;
  mode?: 'standalone' | 'embedded';
  answers?: Answers;
  onAnswers?: (next: Answers) => void;
  reveal?: boolean;
};

export default function DrillApp({
  drill,
  mode = 'standalone',
  answers: controlledAnswers,
  onAnswers,
  reveal: controlledReveal,
}: Props) {
  const embedded = mode === 'embedded';
  const [localAnswers, setLocalAnswers] = useState<Answers>(() => initialAnswers(drill));
  const [localReveal, setLocalReveal] = useState(false);
  const [clockMode, setClockMode] = useState<'study' | 'timed'>('study');
  const [remaining, setRemaining] = useState(drill.timedSeconds);
  const [running, setRunning] = useState(false);
  const [timeUp, setTimeUp] = useState(false);
  const endRef = useRef(0);
  const answers = embedded && controlledAnswers ? controlledAnswers : localAnswers;
  const setAnswers = embedded && onAnswers ? onAnswers : setLocalAnswers;
  const reveal = embedded ? Boolean(controlledReveal) : localReveal;
  const graded = useMemo(() => (reveal ? gradeDrill(drill, answers) : null), [reveal, drill, answers]);
  const byId = useMemo(() => {
    const map = new Map<string, GradeItem>();
    for (const item of graded?.items ?? []) map.set(item.id, item);
    return map;
  }, [graded]);

  useEffect(() => {
    if (!reveal || embedded || !graded) return;
    writeBest(drill.slug, graded.percent);
  }, [reveal, embedded, graded, drill.slug]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.round((endRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) {
        setRunning(false);
        setTimeUp(true);
        setLocalReveal(true);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [running]);

  function startTimer() {
    endRef.current = Date.now() + remaining * 1000;
    setClockMode('timed');
    setRunning(true);
    setTimeUp(false);
  }

  function pauseTimer() {
    const left = Math.max(0, Math.round((endRef.current - Date.now()) / 1000));
    setRemaining(left);
    setRunning(false);
  }

  function resetTimer() {
    setRunning(false);
    setRemaining(drill.timedSeconds);
    setTimeUp(false);
  }

  function retry() {
    setLocalAnswers(initialAnswers(drill));
    setLocalReveal(false);
    setTimeUp(false);
    resetTimer();
  }

  return (
    <div className="lab-app" data-accent={drill.accent}>
      {!embedded && (
        <div className="lab-bar">
          <div className="mode-switch" role="group" aria-label="Drill mode">
            <button type="button" aria-pressed={clockMode === 'study'} onClick={() => { setClockMode('study'); setRunning(false); }}>
              Study Mode
            </button>
            <button type="button" aria-pressed={clockMode === 'timed'} onClick={() => setClockMode('timed')}>
              Timed Exam Mode
            </button>
          </div>
          {clockMode === 'timed' ? (
            <div className="timer-box">
              <p className="timer" data-testid="drill-timer" aria-live="off">
                {formatClock(remaining)}
              </p>
              <button type="button" onClick={startTimer} disabled={running || remaining === 0}>
                Start
              </button>
              <button type="button" onClick={pauseTimer} disabled={!running}>
                Pause
              </button>
              <button type="button" onClick={resetTimer}>
                Reset
              </button>
            </div>
          ) : (
            <p className="timer-note">Study Mode is untimed.</p>
          )}
        </div>
      )}
      <p className="scenario">{drill.scenario}</p>
      {drill.parts.map((part) => {
        if (part.type === 'zone-placement') {
          return (
            <ZoneBoard key={part.id} part={part} answers={answers} onAnswers={setAnswers} reveal={reveal} byId={byId} />
          );
        }
        if (part.type === 'acl-builder') {
          return (
            <AclBuilder key={part.id} part={part} answers={answers} onAnswers={setAnswers} reveal={reveal} byId={byId} />
          );
        }
        if (part.type === 'triage') {
          return (
            <TriageBoard key={part.id} part={part} answers={answers} onAnswers={setAnswers} reveal={reveal} byId={byId} />
          );
        }
        return (
          <MatchBoard key={part.id} part={part} answers={answers} onAnswers={setAnswers} reveal={reveal} byId={byId} />
        );
      })}
      {!embedded && (
        <div className="grade-bar">
          <button
            type="button"
            className="lab-btn lab-btn-primary"
            data-testid="grade-drill"
            onClick={() => {
              setLocalReveal(true);
              setRunning(false);
            }}
          >
            Grade Drill
          </button>
          <button type="button" className="lab-btn" data-testid="reset-drill" onClick={retry}>
            Reset / Retry
          </button>
        </div>
      )}
      {graded && (
        <section className="grade-result" data-testid="grade-result" aria-live="polite">
          {timeUp && <p className="time-up">Time is up. The drill was graded.</p>}
          <h3>
            Score {graded.correct} of {graded.total} · {graded.percent}%
          </h3>
          <progress value={graded.percent} max={100}>
            {graded.percent}%
          </progress>
          <h4>Security+ domain breakdown</h4>
          <DomainBars rows={graded.domains} />
        </section>
      )}
    </div>
  );
}
