import { DOMAIN_NAMES, DOMAIN_ORDER, type DomainId, type DomainScore } from '../pbq/types';
import type { PracticeExam } from './types';

export type ReadinessOption = {
  id: 'A' | 'B' | 'C' | 'D';
  text: string;
};

export type ReadinessQuestion = {
  id: string;
  n: number;
  domain: DomainId;
  stem: string;
  options: ReadinessOption[];
  answer: 'A' | 'B' | 'C' | 'D';
  why: string;
  trap: string;
};

export type ReadinessQuiz = {
  id: string;
  title: string;
  minutes: number;
  seconds: number;
  benchmark: number;
  questions: ReadinessQuestion[];
};

export const READINESS_SLUG = 'readiness';

export const DOMAIN_DRILLS: Record<DomainId, { href: string; label: string }[]> = {
  D1: [],
  D2: [{ href: '/pbq-lab/pbq-04/', label: 'PBQ-04 Infected hosts, impossible travel, and DNS' }],
  D3: [{ href: '/pbq-lab/pbq-01/', label: 'PBQ-01 Firewalls, ACLs, and network diagrams' }],
  D4: [
    { href: '/pbq-lab/pbq-02/', label: 'PBQ-02 Log analysis and SIEM alerts' },
    { href: '/pbq-lab/pbq-03/', label: 'PBQ-03 Vulnerability triage and incident response' },
  ],
  D5: [],
};

const EXPECTED: Record<DomainId, number> = { D1: 3, D2: 3, D3: 3, D4: 3, D5: 3 };

export function validateReadiness(quiz: ReadinessQuiz, practice: PracticeExam) {
  if (quiz.questions.length !== 15) {
    throw new Error(`Readiness quiz needs 15 questions, found ${quiz.questions.length}`);
  }
  const counts: Record<DomainId, number> = { D1: 0, D2: 0, D3: 0, D4: 0, D5: 0 };
  const practiceStems = new Set(
    practice.questions.filter((question) => question.kind === 'mcq').map((question) => question.stem.trim()),
  );
  quiz.questions.forEach((question, index) => {
    if (question.n !== index + 1) throw new Error(`Question ${question.id} is out of order`);
    counts[question.domain] += 1;
    const letters = question.options.map((option) => option.id).join('');
    if (letters !== 'ABCD') throw new Error(`${question.id} options must be A through D`);
    if (!question.options.some((option) => option.id === question.answer)) {
      throw new Error(`${question.id} answer is missing`);
    }
    if (!question.why || !question.trap) throw new Error(`${question.id} needs a why and a trap`);
    if (practiceStems.has(question.stem.trim())) {
      throw new Error(`${question.id} repeats a practice-exam stem`);
    }
  });
  for (const id of DOMAIN_ORDER) {
    if (counts[id] !== EXPECTED[id]) {
      throw new Error(`${id} has ${counts[id]} readiness questions, expected ${EXPECTED[id]}`);
    }
  }
  const blob = JSON.stringify(quiz);
  if (blob.includes('®') || blob.includes('WATCHTOWER') || blob.includes('tag=') || /mascot/i.test(blob)) {
    throw new Error('Readiness quiz contains forbidden branding or tracking text');
  }
}

export type ReadinessScore = {
  correct: number;
  total: number;
  percent: number;
  domains: Array<DomainScore & { callout: 'strongest' | 'weakest' | 'both' | 'none' }>;
  strongest: DomainId[];
  weakest: DomainId[];
};

export function scoreReadiness(quiz: ReadinessQuiz, picks: Record<string, string>): ReadinessScore {
  const buckets = new Map<DomainId, { earned: number; possible: number }>();
  for (const id of DOMAIN_ORDER) buckets.set(id, { earned: 0, possible: 0 });
  let correct = 0;
  for (const question of quiz.questions) {
    const bucket = buckets.get(question.domain)!;
    bucket.possible += 1;
    if (picks[question.id] === question.answer) {
      bucket.earned += 1;
      correct += 1;
    }
  }
  const domains = DOMAIN_ORDER.map((id) => {
    const bucket = buckets.get(id)!;
    return {
      id,
      name: DOMAIN_NAMES[id],
      earned: bucket.earned,
      possible: bucket.possible,
      percent: bucket.possible === 0 ? 0 : Math.round((bucket.earned / bucket.possible) * 100),
      callout: 'none' as const,
    };
  });
  const percents = domains.map((domain) => domain.percent);
  const high = Math.max(...percents);
  const low = Math.min(...percents);
  const strongest = domains.filter((domain) => domain.percent === high).map((domain) => domain.id);
  const weakest = domains.filter((domain) => domain.percent === low).map((domain) => domain.id);
  const marked = domains.map((domain) => {
    const isHigh = domain.percent === high;
    const isLow = domain.percent === low;
    let callout: 'strongest' | 'weakest' | 'both' | 'none' = 'none';
    if (high === low) callout = 'both';
    else if (isHigh) callout = 'strongest';
    else if (isLow) callout = 'weakest';
    return { ...domain, callout };
  });
  return {
    correct,
    total: quiz.questions.length,
    percent: quiz.questions.length === 0 ? 0 : Math.round((correct / quiz.questions.length) * 100),
    domains: marked,
    strongest,
    weakest,
  };
}
