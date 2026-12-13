import { gradeDrill, initialAnswers, pbqTouched } from '../pbq/grade';
import {
  DOMAIN_NAMES,
  DOMAIN_ORDER,
  type Answers,
  type DomainId,
  type DomainScore,
  type Drill,
  type GradeItem,
} from '../pbq/types';
import type { ExamQuestion, PracticeExam } from './types';

export type StoredExam = {
  mode: 'exam' | 'study';
  remaining: number;
  running: boolean;
  index: number;
  flags: Record<string, boolean>;
  picks: Record<string, string>;
  pbq: Record<string, Answers>;
  checked: Record<string, boolean>;
  finished: boolean;
};

export type ReviewRow = {
  id: string;
  n: number;
  kind: 'mcq' | 'pbq';
  domainName: string;
  stem: string;
  given: string;
  expected: string;
  why: string;
  trap: string;
  ok: boolean;
  earned: number;
  flagged: boolean;
  slug?: string;
  items?: GradeItem[];
};

export type ExamResult = {
  earned: number;
  total: number;
  percent: number;
  ready: boolean;
  band: string;
  domains: DomainScore[];
  reviews: ReviewRow[];
};

function emptyDomains(): Map<DomainId, { earned: number; possible: number }> {
  const map = new Map<DomainId, { earned: number; possible: number }>();
  for (const id of DOMAIN_ORDER) map.set(id, { earned: 0, possible: 0 });
  return map;
}

export function isAnswered(question: ExamQuestion, state: StoredExam, drills: Record<string, Drill>): boolean {
  if (question.kind === 'mcq') return Boolean(state.picks[question.id]);
  const drill = drills[question.slug];
  if (!drill) return false;
  return pbqTouched(drill, state.pbq[question.slug] ?? initialAnswers(drill));
}

export function scoreExam(exam: PracticeExam, state: StoredExam, drills: Record<string, Drill>): ExamResult {
  const domains = emptyDomains();
  const reviews: ReviewRow[] = [];
  let earned = 0;

  for (const question of exam.questions) {
    if (question.kind === 'mcq') {
      const pick = state.picks[question.id] ?? '';
      const ok = pick === question.answer;
      const point = ok ? 1 : 0;
      earned += point;
      const bucket = domains.get(question.domain)!;
      bucket.possible += 1;
      bucket.earned += point;
      const given = question.options.find((option) => option.id === pick);
      const expected = question.options.find((option) => option.id === question.answer);
      reviews.push({
        id: question.id,
        n: question.n,
        kind: 'mcq',
        domainName: DOMAIN_NAMES[question.domain],
        stem: question.stem,
        given: given ? `${given.id}. ${given.text}` : 'Not answered',
        expected: expected ? `${expected.id}. ${expected.text}` : question.answer,
        why: question.why,
        trap: question.trap,
        ok,
        earned: point,
        flagged: Boolean(state.flags[question.id]),
      });
      continue;
    }

    const drill = drills[question.slug];
    const answers = state.pbq[question.slug] ?? initialAnswers(drill);
    const graded = gradeDrill(drill, answers);
    const ratio = graded.total === 0 ? 0 : graded.correct / graded.total;
    earned += ratio;
    const counts = new Map<DomainId, { ok: number; total: number }>();
    for (const item of graded.items) {
      const count = counts.get(item.domain) ?? { ok: 0, total: 0 };
      count.total += 1;
      if (item.ok) count.ok += 1;
      counts.set(item.domain, count);
    }
    for (const [domain, count] of counts) {
      const bucket = domains.get(domain)!;
      bucket.possible += count.total / graded.total;
      bucket.earned += count.ok / graded.total;
    }
    reviews.push({
      id: question.id,
      n: question.n,
      kind: 'pbq',
      domainName: 'Interactive PBQ',
      stem: question.stem,
      given: `${graded.correct} of ${graded.total} items`,
      expected: `${graded.total} of ${graded.total} items`,
      why: 'Each PBQ is one of the 80 questions. Partial credit is the fraction of items you placed or selected correctly.',
      trap: 'Skipping a PBQ scores it as zero. You can flag it and come back before the timer ends.',
      ok: graded.total > 0 && graded.correct === graded.total,
      earned: ratio,
      flagged: Boolean(state.flags[question.id]),
      slug: question.slug,
      items: graded.items,
    });
  }

  const total = exam.questions.length;
  const percent = total === 0 ? 0 : (earned / total) * 100;
  const domainRows: DomainScore[] = DOMAIN_ORDER.map((id) => {
    const bucket = domains.get(id)!;
    return {
      id,
      name: DOMAIN_NAMES[id],
      earned: bucket.earned,
      possible: bucket.possible,
      percent: bucket.possible === 0 ? 0 : Math.round((bucket.earned / bucket.possible) * 100),
    };
  });
  let band = 'Keep studying';
  if (percent >= exam.benchmark) band = 'Ready';
  else if (percent >= 70) band = 'Close';
  return {
    earned,
    total,
    percent,
    ready: percent >= exam.benchmark,
    band,
    domains: domainRows,
    reviews,
  };
}

const MCQ_COUNTS: Record<DomainId, number> = { D1: 9, D2: 17, D3: 14, D4: 21, D5: 15 };

export function validateExam(exam: PracticeExam, drills: Drill[]) {
  if (exam.questions.length !== 80) {
    throw new Error(`Expected 80 exam questions, found ${exam.questions.length}`);
  }
  const opening = exam.questions.slice(0, 4);
  opening.forEach((question, index) => {
    const slug = `pbq-0${index + 1}`;
    if (question.kind !== 'pbq' || question.slug !== slug || question.n !== index + 1) {
      throw new Error(`Question ${index + 1} must be the ${slug} drill`);
    }
    if (!drills.some((drill) => drill.slug === slug)) throw new Error(`Missing drill ${slug}`);
  });
  const counts: Record<DomainId, number> = { D1: 0, D2: 0, D3: 0, D4: 0, D5: 0 };
  for (const question of exam.questions.slice(4)) {
    if (question.kind !== 'mcq') throw new Error(`${question.id} must be multiple choice`);
    counts[question.domain] += 1;
    const letters = question.options.map((option) => option.id).join('');
    if (letters !== 'ABCD') throw new Error(`${question.id} options must be A through D`);
    if (!question.options.some((option) => option.id === question.answer)) {
      throw new Error(`${question.id} answer is not in the options`);
    }
    if (!question.why || !question.trap) throw new Error(`${question.id} needs a why and a trap`);
  }
  for (const id of DOMAIN_ORDER) {
    if (counts[id] !== MCQ_COUNTS[id]) {
      throw new Error(`${id} has ${counts[id]} MCQs, expected ${MCQ_COUNTS[id]}`);
    }
  }
  const blob = JSON.stringify(exam);
  if (blob.includes('®') || blob.includes('WATCHTOWER') || blob.includes('tag=')) {
    throw new Error('Exam JSON contains forbidden branding or tracking text');
  }
}
