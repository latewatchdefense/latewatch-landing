import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { formatClock, formatPoints } from '../../lib/clock';
import { isAnswered, scoreExam, type StoredExam } from '../../lib/exam/grade';
import type { PracticeExam } from '../../lib/exam/types';
import { BENCHMARK_NOTICE, STUDY_PACK_URL } from '../../lib/links';
import { initialAnswers } from '../../lib/pbq/grade';
import type { Answers, Drill } from '../../lib/pbq/types';
import DrillApp from '../pbq/DrillApp';
import DomainBars from '../pbq/DomainBars';

type Props = {
  exam: PracticeExam;
  drills: Drill[];
};

const STORAGE_KEY = 'lwd-exam:sy0-701-practice-1';

function blankState(exam: PracticeExam, drills: Drill[]): StoredExam {
  const pbq: Record<string, Answers> = {};
  for (const drill of drills) pbq[drill.slug] = initialAnswers(drill);
  return {
    mode: 'exam',
    remaining: exam.seconds,
    running: false,
    index: 0,
    flags: {},
    picks: {},
    pbq,
    checked: {},
    finished: false,
  };
}

export default function ExamApp({ exam, drills }: Props) {
  const drillMap = useMemo(() => {
    const map: Record<string, Drill> = {};
    for (const drill of drills) map[drill.slug] = drill;
    return map;
  }, [drills]);
  const [state, setState] = useState<StoredExam>(() => blankState(exam, drills));
  const [ready, setReady] = useState(false);
  const [navFilter, setNavFilter] = useState<'all' | 'unanswered' | 'flagged'>('all');
  const [reviewFilter, setReviewFilter] = useState<'all' | 'missed' | 'flagged'>('all');
  const endRef = useRef(0);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as StoredExam & { savedAt?: number };
        const next = blankState(exam, drills);
        next.mode = saved.mode === 'study' ? 'study' : 'exam';
        next.remaining = typeof saved.remaining === 'number' ? saved.remaining : exam.seconds;
        next.running = Boolean(saved.running);
        next.index = Math.min(exam.questions.length - 1, Math.max(0, saved.index ?? 0));
        next.flags = saved.flags ?? {};
        next.picks = saved.picks ?? {};
        next.checked = saved.checked ?? {};
        next.finished = Boolean(saved.finished);
        for (const drill of drills) {
          const prior = saved.pbq?.[drill.slug];
          if (prior) {
            next.pbq[drill.slug] = {
              pick: prior.pick ?? {},
              rules: { ...next.pbq[drill.slug].rules, ...(prior.rules ?? {}) },
            };
          }
        }
        if (next.running && !next.finished) {
          const elapsed = Math.round((Date.now() - (saved.savedAt ?? Date.now())) / 1000);
          next.remaining = Math.max(0, next.remaining - elapsed);
          if (next.remaining === 0) {
            next.running = false;
            next.finished = true;
          }
        }
        if (next.running) endRef.current = Date.now() + next.remaining * 1000;
        setState(next);
      }
    } catch {
      // Ignore a damaged save and start clean.
    }
    setReady(true);
  }, [exam, drills]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, savedAt: Date.now() }));
  }, [ready, state]);

  useEffect(() => {
    if (!state.running || state.finished) return;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.round((endRef.current - Date.now()) / 1000));
      setState((current) => {
        if (left <= 0) return { ...current, remaining: 0, running: false, finished: true };
        if (current.remaining === left) return current;
        return { ...current, remaining: left };
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [state.running, state.finished]);

  const question = exam.questions[state.index];
  const result = state.finished ? scoreExam(exam, state, drillMap) : null;

  function jump(index: number) {
    setState((current) => ({ ...current, index }));
  }

  function start() {
    endRef.current = Date.now() + state.remaining * 1000;
    setState((current) => ({ ...current, mode: 'exam', running: true }));
  }

  function pause() {
    const left = Math.max(0, Math.round((endRef.current - Date.now()) / 1000));
    setState((current) => ({ ...current, running: false, remaining: left }));
  }

  function resetTimer() {
    setState((current) => ({ ...current, running: false, remaining: exam.seconds }));
  }

  function retake() {
    const fresh = blankState(exam, drills);
    setState(fresh);
    setReviewFilter('all');
    localStorage.removeItem(STORAGE_KEY);
  }

  const visibleNav = exam.questions.filter((entry) => {
    if (navFilter === 'flagged') return state.flags[entry.id];
    if (navFilter === 'unanswered') return !isAnswered(entry, state, drillMap);
    return true;
  });

  return (
    <div className="lab-app exam-app">
      <div className="lab-bar">
        <div className="mode-switch" role="group" aria-label="Exam mode">
          <button
            type="button"
            aria-pressed={state.mode === 'study'}
            onClick={() => setState((current) => ({ ...current, mode: 'study', running: false }))}
          >
            Study Mode
          </button>
          <button
            type="button"
            aria-pressed={state.mode === 'exam'}
            onClick={() => setState((current) => ({ ...current, mode: 'exam' }))}
          >
            Exam Mode
          </button>
        </div>
        {state.mode === 'exam' ? (
          <div className="timer-box">
            <p className="timer" data-testid="exam-timer">
              {formatClock(state.remaining)}
            </p>
            <button type="button" data-testid="timer-start" onClick={start} disabled={state.running || state.finished || state.remaining === 0}>
              Start
            </button>
            <button type="button" onClick={pause} disabled={!state.running}>
              Pause
            </button>
            <button type="button" onClick={resetTimer} disabled={state.finished}>
              Reset
            </button>
          </div>
        ) : (
          <p className="timer-note">Study Mode is untimed. Check one answer at a time, or finish to grade all 80.</p>
        )}
      </div>

      {result ? (
        <section className="grade-result" data-testid="exam-results" aria-live="polite">
          {state.remaining === 0 && <p className="time-up">Time is up. The exam was submitted.</p>}
          <h2>
            Score {formatPoints(result.percent)}% · {result.band}
          </h2>
          <p>
            {formatPoints(result.earned)} of {result.total} questions. Each question counts equally. A PBQ earns
            partial credit equal to its item score.
          </p>
          <p className="benchmark" data-testid="benchmark-note">
            {BENCHMARK_NOTICE}
          </p>
          <h3>Domain breakdown</h3>
          <DomainBars rows={result.domains} prefix="domain" />
          <div className="filters" role="toolbar" aria-label="Review filters">
            {(['all', 'missed', 'flagged'] as const).map((entry) => (
              <button key={entry} type="button" aria-pressed={reviewFilter === entry} onClick={() => setReviewFilter(entry)}>
                {entry === 'all' ? 'All' : entry === 'missed' ? 'Missed' : 'Flagged'}
              </button>
            ))}
          </div>
          <ol className="review-list">
            {result.reviews
              .filter((row) => {
                if (reviewFilter === 'missed') return !row.ok;
                if (reviewFilter === 'flagged') return row.flagged;
                return true;
              })
              .map((row) => (
                <li key={row.id} className={row.ok ? 'is-correct' : 'is-wrong'}>
                  <h3>
                    Question {row.n}. {row.domainName}
                    {row.flagged ? ' · Flagged' : ''}
                  </h3>
                  <p>{row.stem}</p>
                  <p>
                    <strong>Your answer:</strong> {row.given}
                  </p>
                  <p>
                    <strong>Correct answer:</strong> {row.expected}
                  </p>
                  <p>
                    <strong>Why.</strong> {row.why}
                  </p>
                  <p>
                    <strong>Trap.</strong> {row.trap}
                  </p>
                  {row.items && (
                    <ul>
                      {row.items.map((item) => (
                        <li key={item.id} className={item.ok ? 'is-correct' : 'is-wrong'}>
                          <p>
                            {item.label}: {item.given}. Expected {item.expected}.
                          </p>
                          <p>
                            <strong>Why.</strong> {item.why}
                          </p>
                          <p className="trap">
                            <strong>Don't Be Dave:</strong> {item.trap}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                  {row.slug && (
                    <p>
                      <a href={`/pbq-lab/${row.slug}/`}>Open {row.slug} in the lab</a>
                      {' · '}
                      <a href={`/dl/${row.slug}`}>Download the cram sheet PDF</a>
                    </p>
                  )}
                </li>
              ))}
          </ol>
          <p>
            <a href={STUDY_PACK_URL} target="_blank" rel="noopener noreferrer">
              View Study Pack on Amazon
            </a>
          </p>
          <button type="button" className="lab-btn" onClick={retake}>
            Retake exam
          </button>
        </section>
      ) : (
        <>
          <div className="filters" role="toolbar" aria-label="Question filters">
            {(['all', 'unanswered', 'flagged'] as const).map((entry) => (
              <button key={entry} type="button" aria-pressed={navFilter === entry} onClick={() => setNavFilter(entry)}>
                {entry === 'all' ? 'All' : entry === 'unanswered' ? 'Unanswered' : 'Flagged'}
              </button>
            ))}
          </div>
          <div className="q-grid" aria-label="Question navigator">
            {visibleNav.map((entry) => {
              const answered = isAnswered(entry, state, drillMap);
              const flagged = Boolean(state.flags[entry.id]);
              const current = entry.n - 1 === state.index;
              return (
                <button
                  key={entry.id}
                  type="button"
                  className={`q-cell${answered ? ' is-answered' : ' is-unanswered'}${flagged ? ' is-flagged' : ''}${current ? ' is-current' : ''}`}
                  data-testid={`q-${entry.n}`}
                  aria-current={current ? 'true' : undefined}
                  aria-label={`Question ${entry.n}${answered ? ', answered' : ', unanswered'}${flagged ? ', flagged' : ''}`}
                  onClick={() => jump(entry.n - 1)}
                >
                  {entry.n}
                </button>
              );
            })}
          </div>
          {question && (
            <article className="question-card" aria-labelledby="question-heading">
              <div className="question-top">
                <h2 id="question-heading">
                  Question {question.n} of {exam.questions.length}
                </h2>
                <button
                  type="button"
                  data-testid="flag-review"
                  aria-pressed={Boolean(state.flags[question.id])}
                  onClick={() =>
                    setState((current) => ({
                      ...current,
                      flags: { ...current.flags, [question.id]: !current.flags[question.id] },
                    }))
                  }
                >
                  {state.flags[question.id] ? 'Flagged for review' : 'Flag for Review'}
                </button>
              </div>
              <p className="stem">{question.stem}</p>
              {question.kind === 'mcq' ? (
                <fieldset>
                  <legend className="visually-hidden">Choose the best answer</legend>
                  {question.options.map((option) => {
                    const picked = state.picks[question.id] === option.id;
                    const show = state.mode === 'study' && state.checked[question.id];
                    const ok = option.id === question.answer;
                    return (
                      <label key={option.id} className={show ? (ok ? 'choice is-correct' : picked ? 'choice is-wrong' : 'choice') : 'choice'}>
                        <input
                          type="radio"
                          name={question.id}
                          value={option.id}
                          checked={picked}
                          onChange={() =>
                            setState((current) => ({
                              ...current,
                              picks: { ...current.picks, [question.id]: option.id },
                            }))
                          }
                        />
                        <span className="letter">{option.id}</span>
                        <span>{option.text}</span>
                      </label>
                    );
                  })}
                </fieldset>
              ) : (
                drillMap[question.slug] && (
                  <DrillApp
                    drill={drillMap[question.slug]}
                    mode="embedded"
                    answers={state.pbq[question.slug]}
                    reveal={state.mode === 'study' && Boolean(state.checked[question.id])}
                    onAnswers={(next) =>
                      setState((current) => ({
                        ...current,
                        pbq: { ...current.pbq, [question.slug]: next },
                      }))
                    }
                  />
                )
              )}
              {state.mode === 'study' && state.checked[question.id] && question.kind === 'mcq' && (
                <div className="explain">
                  <p>
                    <strong>Why.</strong> {question.why}
                  </p>
                  <p>
                    <strong>Trap.</strong> {question.trap}
                  </p>
                </div>
              )}
              <div className="grade-bar">
                <button type="button" onClick={() => jump(Math.max(0, state.index - 1))} disabled={state.index === 0}>
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => jump(Math.min(exam.questions.length - 1, state.index + 1))}
                  disabled={state.index === exam.questions.length - 1}
                >
                  Next
                </button>
                {state.mode === 'study' && (
                  <button
                    type="button"
                    onClick={() =>
                      setState((current) => ({
                        ...current,
                        checked: { ...current.checked, [question.id]: true },
                      }))
                    }
                  >
                    Check answer
                  </button>
                )}
                <button
                  type="button"
                  className="lab-btn lab-btn-primary"
                  data-testid="finish-exam"
                  onClick={() => setState((current) => ({ ...current, running: false, finished: true }))}
                >
                  Finish Exam
                </button>
              </div>
            </article>
          )}
        </>
      )}
    </div>
  );
}
