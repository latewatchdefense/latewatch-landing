import type { DomainId } from '../pbq/types';

export type McqOption = {
  id: 'A' | 'B' | 'C' | 'D';
  text: string;
};

export type McqQuestion = {
  id: string;
  n: number;
  kind: 'mcq';
  domain: DomainId;
  stem: string;
  options: McqOption[];
  answer: 'A' | 'B' | 'C' | 'D';
  why: string;
  trap: string;
};

export type PbqQuestion = {
  id: string;
  n: number;
  kind: 'pbq';
  slug: string;
  stem: string;
};

export type ExamQuestion = McqQuestion | PbqQuestion;

export type PracticeExam = {
  id: string;
  title: string;
  minutes: number;
  seconds: number;
  benchmark: number;
  questions: ExamQuestion[];
};
