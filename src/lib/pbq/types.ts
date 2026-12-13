export type DomainId = 'D1' | 'D2' | 'D3' | 'D4' | 'D5';

export const DOMAIN_NAMES: Record<DomainId, string> = {
  D1: 'General Security Concepts',
  D2: 'Threats, Vulnerabilities, and Mitigations',
  D3: 'Security Architecture',
  D4: 'Security Operations',
  D5: 'Security Program Management and Oversight',
};

export const DOMAIN_ORDER: DomainId[] = ['D1', 'D2', 'D3', 'D4', 'D5'];

export type Accent = 'sky' | 'violet' | 'emerald' | 'sunset';

export type Option = {
  id: string;
  text: string;
};

export type Zone = {
  id: string;
  label: string;
  detail: string;
};

export type PlaceItem = {
  id: string;
  label: string;
  detail: string;
  answer: string;
  why: string;
  trap: string;
};

export type ZonePart = {
  id: string;
  type: 'zone-placement';
  domain: DomainId;
  title: string;
  instructions: string;
  zones: Zone[];
  items: PlaceItem[];
};

export type Rule = {
  id: string;
  action: string;
  proto: string;
  source: string;
  destination: string;
  port: string;
};

export type PacketCase = {
  id: string;
  label: string;
  proto: string;
  source: string;
  destination: string;
  port: string;
  expect: 'ALLOW' | 'DENY';
  why: string;
  trap: string;
};

export type PortRow = {
  id: string;
  source: string;
  destination: string;
  requirement: string;
  options: Option[];
  answer: string;
  why: string;
  trap: string;
};

export type AclPart = {
  id: string;
  type: 'acl-builder';
  domain: DomainId;
  title: string;
  instructions: string;
  goal: string;
  fields: {
    action: string[];
    proto: string[];
    source: string[];
    destination: string[];
    port: string[];
  };
  startRules: Rule[];
  cases: PacketCase[];
  portRows: PortRow[];
};

export type Evidence = {
  id: string;
  tag: string;
  text: string;
};

export type Prompt = {
  id: string;
  label: string;
  options: Option[];
  answer: string;
  why: string;
  trap: string;
  domain?: DomainId;
};

export type TriagePart = {
  id: string;
  type: 'triage';
  domain: DomainId;
  title: string;
  instructions: string;
  layout: 'logs' | 'findings';
  evidence: Evidence[];
  prompts: Prompt[];
};

export type MatchField = {
  id: string;
  label: string;
  options: Option[];
  answer: string;
  why: string;
  trap: string;
  domain?: DomainId;
};

export type MatchRow = {
  id: string;
  title: string;
  subtitle?: string;
  evidence?: string;
  fields: MatchField[];
};

export type MatchPart = {
  id: string;
  type: 'match';
  domain: DomainId;
  title: string;
  instructions: string;
  logs?: Evidence[];
  rows: MatchRow[];
};

export type Part = ZonePart | AclPart | TriagePart | MatchPart;

export type Drill = {
  slug: string;
  code: string;
  title: string;
  summary: string;
  exams: string[];
  minutes: number;
  timedSeconds: number;
  accent: Accent;
  template: string;
  scenario: string;
  parts: Part[];
};

export type Answers = {
  pick: Record<string, string>;
  rules: Record<string, Rule[]>;
};

export type GradeItem = {
  id: string;
  domain: DomainId;
  ok: boolean;
  label: string;
  given: string;
  expected: string;
  why: string;
  trap: string;
};

export type DomainScore = {
  id: DomainId;
  name: string;
  earned: number;
  possible: number;
  percent: number;
};

export type DrillGrade = {
  items: GradeItem[];
  correct: number;
  total: number;
  percent: number;
  domains: DomainScore[];
};
