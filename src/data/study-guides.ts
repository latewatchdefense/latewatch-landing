export type StudyGuideCategory = 'Domain Guides' | 'Deep Dives' | 'PBQ Practice';

export type StudyGuide = {
  order: number;
  slug: string;
  filename: string;
  title: string;
  category: StudyGuideCategory;
  description: string;
  pages: number;
  bytes: number;
  sha256: string;
};

export const studyGuideDisclaimer =
  'Independent free study guide by Late Watch Defense™ (latewatchdefense.com). Not affiliated with or endorsed by CompTIA. CompTIA® and CySA+® are registered trademarks of CompTIA, Inc.';

export const studyGuidePdfBase = '/downloads/cysa-v4';

export const studyGuides: StudyGuide[] = [
  {
    order: 1,
    slug: 'logs-and-threats-study-guide',
    filename: 'cysa-v4-logs-and-threats-study-guide.pdf',
    title: 'CompTIA CySA+ V4 (CS0-004) — Reading Logs, Threats & SOC Triage Study Guide',
    category: 'Deep Dives',
    description:
      'A practical guide to reading Windows, Linux, firewall, web, and cloud logs and tying each finding to CS0-004 objectives.',
    pages: 15,
    bytes: 359337,
    sha256: 'f747449ebeb9f42fef1b2c0bfe48d3f0e7a4582d31bcd4b281515820dfdddb0b',
  },
  {
    order: 2,
    slug: 'log-mastery-deep-dive',
    filename: 'cysa-v4-log-mastery-deep-dive.pdf',
    title: 'CompTIA CySA+ V4 (CS0-004) — Log Mastery Deep Dive & Visual Flowchart Reference',
    category: 'Deep Dives',
    description:
      'Field-by-field log analysis with decision flowcharts for authentication, Sysmon, PowerShell, network, web, cloud, and email evidence.',
    pages: 17,
    bytes: 494113,
    sha256: '27f15e581f40d2fea9aa8db9d15fd381dd2935cbc2520fac33c5a438a1738178',
  },
  {
    order: 3,
    slug: 'pbq-practice-workbook',
    filename: 'cysa-v4-pbq-practice-workbook.pdf',
    title: 'CompTIA CySA+ V4 (CS0-004) — PBQ Practice Workbook',
    category: 'PBQ Practice',
    description: 'Eight original performance-based SOC scenarios to work before checking the companion answer key.',
    pages: 10,
    bytes: 270349,
    sha256: 'baeb0d9d2961f30bc8f0df200933b3393a4ad6fe0acf4e1e10273363dfdd46ed',
  },
  {
    order: 4,
    slug: 'pbq-answer-key',
    filename: 'cysa-v4-pbq-answer-key.pdf',
    title: 'CompTIA CySA+ V4 (CS0-004) — PBQ Answer Key & Walkthroughs',
    category: 'PBQ Practice',
    description:
      'Analyst reasoning, distractor traps, objective mappings, and memory hooks for all eight PBQ workbook scenarios.',
    pages: 4,
    bytes: 209697,
    sha256: '6047a674b33c0e728b390b1317697d94fa68c7bf446f417b423911aab699833b',
  },
  {
    order: 5,
    slug: 'ai-secops-soar-architecture',
    filename: 'cysa-v4-ai-secops-soar-architecture.pdf',
    title: 'CompTIA CySA+ V4 (CS0-004): AI in SecOps, SOAR & Modern Architecture Deep Dive',
    category: 'Deep Dives',
    description:
      'Domain 1 deep dive on AI in SecOps, SOAR playbooks, Zero Trust and SASE, cloud-native defenses, IAM/PAM, and OT/ICS.',
    pages: 19,
    bytes: 474131,
    sha256: '9b1dd1c56f5c47e78bfe3524b6a8edfa25579354f541cd0e0bd21a36ca165c89',
  },
  {
    order: 6,
    slug: 'analyst-tools-rules-manual',
    filename: 'cysa-v4-analyst-tools-rules-manual.pdf',
    title: 'CompTIA CySA+ V4 (CS0-004): Analyst Tools, Commands & Detection Rules Field Manual',
    category: 'Deep Dives',
    description:
      'Syntax and output breakdowns for Nmap, Wireshark, tcpdump, Snort, Suricata, YARA, Sigma, SIEM queries, CyberChef, and regex.',
    pages: 19,
    bytes: 510454,
    sha256: '919838e4349cf414dcfa178c9318ee196e268bc7824ac38f8ef69c6c1d1f8c91',
  },
  {
    order: 7,
    slug: 'domain-1-security-operations',
    filename: 'cysa-v4-domain-1-security-operations.pdf',
    title: 'CompTIA CySA+ V4 (CS0-004) Domain 1 — Security Operations',
    category: 'Domain Guides',
    description:
      'Domain 1 (34%) study guide covering architecture, malicious indicators, analyst tools, threat hunting, SOC efficiency, and AI in SecOps.',
    pages: 25,
    bytes: 401871,
    sha256: '545a07f975c8ebaa2e68808e93d5f418508d1353ea0f2dd33d2ef12944774adc',
  },
  {
    order: 8,
    slug: 'domain-2-vulnerability-management',
    filename: 'cysa-v4-domain-2-vulnerability-management.pdf',
    title: 'CompTIA CySA+ V4 (CS0-004) Domain 2 — Vulnerability Management',
    category: 'Domain Guides',
    description:
      'Domain 2 (26%) study guide covering scanning, scan analysis, CVSS, EPSS, CISA KEV, SBOM, prioritization, and controls.',
    pages: 28,
    bytes: 394897,
    sha256: 'dbf05e882999f698e7dae78c772497da308a64e6f171b0520bd85ff83d676df4',
  },
  {
    order: 9,
    slug: 'domain-3-incident-response',
    filename: 'cysa-v4-domain-3-incident-response.pdf',
    title: 'CompTIA CySA+ V4 (CS0-004) Domain 3 — Incident Response and Management',
    category: 'Domain Guides',
    description:
      'Domain 3 (24%) study guide covering attack frameworks, the IR lifecycle, evidence handling, containment, and root cause.',
    pages: 26,
    bytes: 392998,
    sha256: 'c3012e4798cbaa5d665f2a94bc1f5e59863a8e27603500d53282cff17bfab563',
  },
  {
    order: 10,
    slug: 'domain-4-reporting-and-communication',
    filename: 'cysa-v4-domain-4-reporting-and-communication.pdf',
    title: 'CompTIA CySA+ V4 (CS0-004) Domain 4 — Reporting and Communication',
    category: 'Domain Guides',
    description:
      'Domain 4 (16%) study guide covering vulnerability reporting, dashboards, escalation, post-incident reviews, and SOC metrics.',
    pages: 26,
    bytes: 378580,
    sha256: '532fe314e2011aa3c79acd40d9ad15d5267b742f29de34e2b213a62d338cd20e',
  },
];

const sectionSlugOrder: Record<StudyGuideCategory, string[]> = {
  'Domain Guides': [
    'domain-1-security-operations',
    'domain-2-vulnerability-management',
    'domain-3-incident-response',
    'domain-4-reporting-and-communication',
  ],
  'Deep Dives': [
    'logs-and-threats-study-guide',
    'log-mastery-deep-dive',
    'ai-secops-soar-architecture',
    'analyst-tools-rules-manual',
  ],
  'PBQ Practice': ['pbq-practice-workbook', 'pbq-answer-key'],
};

export const studyGuideSections: {
  id: string;
  category: StudyGuideCategory;
  heading: string;
  lede: string;
}[] = [
  {
    id: 'domain-guides',
    category: 'Domain Guides',
    heading: 'Domain Guides',
    lede: 'One study guide for each CompTIA CySA+ V4 (CS0-004) exam domain, in order 1 through 4.',
  },
  {
    id: 'deep-dives',
    category: 'Deep Dives',
    heading: 'Deep Dives',
    lede: 'Longer guides for logs, threat triage, AI in SecOps, SOAR, and analyst tools.',
  },
  {
    id: 'pbq-practice',
    category: 'PBQ Practice',
    heading: 'PBQ Practice',
    lede: 'Work the practice workbook first, then check the answer key and walkthroughs.',
  },
];

export function guidesForCategory(category: StudyGuideCategory) {
  const bySlug = new Map(studyGuides.map((guide) => [guide.slug, guide]));
  return sectionSlugOrder[category].map((slug) => {
    const guide = bySlug.get(slug);
    if (!guide) {
      throw new Error(`Missing study guide slug: ${slug}`);
    }
    return guide;
  });
}

export function studyGuideHref(filename: string) {
  return `${studyGuidePdfBase}/${filename}`;
}

export function formatFileSize(bytes: number) {
  const kilobytes = Math.round(bytes / 1024);
  return `${kilobytes} KB`;
}

export function pageLabel(pages: number) {
  return pages === 1 ? '1 page' : `${pages} pages`;
}
