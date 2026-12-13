import { useEffect, useRef, useState } from 'preact/hooks';
import { formatClock } from '../../lib/clock';
import {
  DOMAIN_DRILLS,
  scoreReadiness,
  READINESS_SLUG,
  type ReadinessQuiz,
} from '../../lib/exam/readiness';
import { BENCHMARK_NOTICE, STUDY_PACK_URL } from '../../lib/links';
import { DOMAIN_NAMES } from '../../lib/pbq/types';
import { writeBest } from '../../lib/pbq/storage';

type Props = {
  quiz: ReadinessQuiz;
};

type Mode = 'untimed' | 'timed';

type QuizState = {
  mode: Mode;
  remaining: number;
  running: boolean;
  index: number;
  picks: Record<string, string>;
  finished: boolean;
};

const STORAGE_KEY = 'lwd-readiness:sy0-701';

function blank(quiz: ReadinessQuiz): QuizState {
  return {
    mode: 'untimed',
    remaining: quiz.seconds,
    running: false,
    index: 0,
    picks: {},
    finished: false,
  };
}

export default function ReadinessQuizApp({ quiz }: Props) {
  const [state, setState] = useState<QuizState>(() => blank(quiz));
  const [ready, setReady] = useState(false);
  const endRef = useRef(0);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as QuizState & { savedAt?: number };
        const next = blank(quiz);
        next.mode = saved.mode === 'timed' ? 'timed' : 'untimed';
        next.remaining = typeof saved.remaining === 'number' ? saved.remaining : quiz.seconds;
        next.running = Boolean(saved.running);
        next.index = Math.min(quiz.questions.length - 1, Math.max(0, saved.index ?? 0));
        next.picks = saved.picks ?? {};
        next.finished = Boolean(saved.finished);
        if (next.running && !next.finished && next.mode === 'timed') {
          const elapsed = Math.round((Date.now() - (saved.savedAt ?? Date.now())) / 1000);
          next.remaining = Math.max(0, next.remaining - elapsed);
          if (next.remaining === 0) {
            next.running = false;
            next.finished = true;
          }
        }
        if (next.running) endRef.current = Date.now() + next.remaining * 1000;
        if (next.finished) writeBest(READINESS_SLUG, scoreReadiness(quiz, next.picks).percent);
        setState(next);
      }
    } catch {
      // A damaged save starts a fresh quiz.
    }
    setReady(true);
  }, [quiz]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, savedAt: Date.now() }));
    if (state.finished) writeBest(READINESS_SLUG, scoreReadiness(quiz, state.picks).percent);
  }, [ready, state, quiz]);

  useEffect(() => {
    if (!state.running || state.finished || state.mode !== 'timed') return;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.round((endRef.current - Date.now()) / 1000));
      setState((current) => {
        if (left <= 0) return { ...current, remaining: 0, running: false, finished: true };
        if (current.remaining === left) return current;
        return { ...current, remaining: left };
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [state.running, state.finished, state.mode]);

  const question = quiz.questions[state.index];
  const result = state.finished ? scoreReadiness(quiz, state.picks) : null;

  function finish() {
    setState((current) => ({ ...current, running: false, finished: true }));
  }

  function retake() {
    const fresh = blank(quiz);
    setState(fresh);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...fresh, savedAt: Date.now() }));
  }

  return (
    <div className="lab-app readiness-app">
      <div className="lab-bar">
        <div className="mode-switch" role="group" aria-label="Quiz timing">
          <button
            type="button"
            aria-pressed={state.mode === 'untimed'}
            onClick={() => setState((current) => ({ ...current, mode: 'untimed', running: false }))}
          >
            Untimed Quick Check
          </button>
          <button
            type="button"
            aria-pressed={state.mode === 'timed'}
            onClick={() => setState((current) => ({ ...current, mode: 'timed' }))}
          >
            Timed 5:00 Sprint
          </button>
        </div>
        {state.mode === 'timed' ? (
          <div className="timer-box">
            <p className="timer" data-testid="readiness-timer">
              {formatClock(state.remaining)}
            </p>
            <button
              type="button"
              onClick={() => {
                endRef.current = Date.now() + state.remaining * 1000;
                setState((current) => ({ ...current, running: true, finished: false }));
              }}
              disabled={state.running || state.finished || state.remaining === 0}
            >
              Start
            </button>
            <button
              type="button"
              onClick={() => {
                const left = Math.max(0, Math.round((endRef.current - Date.now()) / 1000));
                setState((current) => ({ ...current, running: false, remaining: left }));
              }}
              disabled={!state.running}
            >
              Pause
            </button>
            <button
              type="button"
              onClick={() => setState((current) => ({ ...current, running: false, remaining: quiz.seconds }))}
              disabled={state.finished}
            >
              Reset
            </button>
          </div>
        ) : (
          <p className="timer-note">Untimed Quick Check. Switch on the 5:00 sprint if you want the clock.</p>
        )}
      </div>

      {result ? (
        <section className="grade-result" data-testid="readiness-results" aria-live="polite">
          {state.remaining === 0 && state.mode === 'timed' && <p className="time-up">Time is up. The quiz was submitted.</p>}
          <h2>
            Score {result.correct} of {result.total} · {result.percent}%
          </h2>
          <p className="benchmark" data-testid="benchmark-note">
            {BENCHMARK_NOTICE}
          </p>
          <h3>Domain breakdown</h3>
          <ul className="domain-list" data-testid="domain-breakdown">
            {result.domains.map((domain) => (
              <li key={domain.id} data-testid={`domain-${domain.id.slice(1)}`} className={domain.callout === 'weakest' ? 'is-weak' : undefined}>
                <div className="domain-label">
                  <span>
                    Domain {domain.id.slice(1)}. {domain.name}
                  </span>
                  <span>
                    {domain.earned}/{domain.possible} · {domain.percent}%
                    {domain.callout === 'strongest' ? ' · Strongest' : ''}
                    {domain.callout === 'weakest' ? ' · Weakest' : ''}
                    {domain.callout === 'both' ? ' · Strongest and weakest are even' : ''}
                  </span>
                </div>
                <progress className={domain.callout === 'weakest' ? 'is-weak' : undefined} value={domain.percent} max={100}>
                  {domain.percent}%
                </progress>
              </li>
            ))}
          </ul>
          <h3>Next steps</h3>
          <ul className="next-steps">
            {result.domains
              .filter((domain) => domain.callout === 'weakest' || domain.callout === 'both')
              .map((domain) => (
                <li key={domain.id}>
                  <p>
                    <strong>
                      {domain.callout === 'both' ? 'Even' : 'Weakest'}: Domain {domain.id.slice(1)}. {DOMAIN_NAMES[domain.id]}
                    </strong>{' '}
                    ({domain.percent}%).
                  </p>
                  {DOMAIN_DRILLS[domain.id].length > 0 ? (
                    <ul>
                      {DOMAIN_DRILLS[domain.id].map((drill) => (
                        <li key={drill.href}>
                          <a href={drill.href}>{drill.label}</a>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>Use the cram sheets and the 90-minute practice exam for this domain.</p>
                  )}
                </li>
              ))}
          </ul>
          <ul className="next-steps">
            <li>
              <a href="/pbq-lab/pbq-01/">PBQ-01 Firewalls, ACLs, and network diagrams</a>
            </li>
            <li>
              <a href="/pbq-lab/pbq-02/">PBQ-02 Log analysis and SIEM alerts</a>
            </li>
            <li>
              <a href="/pbq-lab/pbq-03/">PBQ-03 Vulnerability triage and incident response</a>
            </li>
            <li>
              <a href="/pbq-lab/pbq-04/">PBQ-04 Infected hosts, impossible travel, and DNS</a>
            </li>
            <li>
              <a href="/cram-sheets/">Cram sheets</a>
            </li>
            <li>
              <a href="/pbq-lab/exam/">90-Minute SY0-701 Practice Exam</a>
            </li>
            <li>
              <a href={STUDY_PACK_URL} target="_blank" rel="noopener noreferrer">
                View Study Pack on Amazon
              </a>
              <span> A review beside a full course.</span>
            </li>
          </ul>
          <h3>Review</h3>
          <ol className="review-list">
            {quiz.questions.map((item) => {
              const picked = state.picks[item.id] ?? '';
              const ok = picked === item.answer;
              const given = item.options.find((option) => option.id === picked);
              const expected = item.options.find((option) => option.id === item.answer);
              return (
                <li key={item.id} className={ok ? 'is-correct' : 'is-wrong'}>
                  <h3>
                    Question {item.n}. {DOMAIN_NAMES[item.domain]}
                  </h3>
                  <p>{item.stem}</p>
                  <p>
                    <strong>Your answer:</strong> {given ? `${given.id}. ${given.text}` : 'Not answered'}
                  </p>
                  <p>
                    <strong>Correct answer:</strong> {expected ? `${expected.id}. ${expected.text}` : item.answer}
                  </p>
                  <p>
                    <strong>Why.</strong> {item.why}
                  </p>
                  <p className="trap">
                    <strong>Don't Be Dave:</strong> {item.trap}
                  </p>
                </li>
              );
            })}
          </ol>
          <button type="button" className="lab-btn" onClick={retake}>
            Retake quiz
          </button>
        </section>
      ) : (
        question && (
          <>
            <p className="progress-label" data-testid="readiness-progress">
              Question {question.n} of {quiz.questions.length}
            </p>
            <div className="q-grid" aria-label="Question navigator">
              {quiz.questions.map((item) => {
                const current = item.n - 1 === state.index;
                const answered = Boolean(state.picks[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`q-cell${answered ? ' is-answered' : ''}${current ? ' is-current' : ''}`}
                    data-testid={`q-${item.n}`}
                    aria-current={current ? 'true' : undefined}
                    aria-label={`Question ${item.n}${answered ? ', answered' : ''}`}
                    onClick={() => setState((currentState) => ({ ...currentState, index: item.n - 1 }))}
                  >
                    {item.n}
                  </button>
                );
              })}
            </div>
            <article className="question-card" aria-labelledby="readiness-heading">
              <h2 id="readiness-heading">
                Question {question.n} of {quiz.questions.length}
              </h2>
              <p className="kicker">
                Domain {question.domain.slice(1)}. {DOMAIN_NAMES[question.domain]}
              </p>
              <p className="stem">{question.stem}</p>
              <fieldset>
                <legend className="visually-hidden">Choose the best answer</legend>
                {question.options.map((option) => (
                  <label key={option.id} className="choice">
                    <input
                      type="radio"
                      name={question.id}
                      value={option.id}
                      checked={state.picks[question.id] === option.id}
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
                ))}
              </fieldset>
              <div className="grade-bar">
                <button
                  type="button"
                  onClick={() => setState((current) => ({ ...current, index: Math.max(0, current.index - 1) }))}
                  disabled={state.index === 0}
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setState((current) => ({
                      ...current,
                      index: Math.min(quiz.questions.length - 1, current.index + 1),
                    }))
                  }
                  disabled={state.index === quiz.questions.length - 1}
                >
                  Next
                </button>
                <button type="button" className="lab-btn lab-btn-primary" data-testid="finish-quiz" onClick={finish}>
                  Finish quiz
                </button>
              </div>
            </article>
          </>
        )
      )}
    </div>
  );
}
