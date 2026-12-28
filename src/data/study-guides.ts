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
  'Independent free study guide by Late Watch Defense™ (latewatchdefense.com). Not affiliated with or endorsed by CompTIA. CompTIA and CompTIA CySA+ are trademarks of CompTIA, Inc.';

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
    bytes: 361711,
    sha256: '905c3f3f389a284a7303f530e5f63ac76008a982c78afc762fb9a2a6b616bcd8',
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
    bytes: 504386,
    sha256: '631079e8a31b30c55c1d6f240578795651c3e220aa60e566d981ee81931c25a2',
  },
  {
    order: 3,
    slug: 'pbq-practice-workbook',
    filename: 'cysa-v4-pbq-practice-workbook.pdf',
    title: 'CompTIA CySA+ V4 (CS0-004) — PBQ Practice Workbook',
    category: 'PBQ Practice',
    description: 'Eight original performance-based SOC scenarios to work before checking the companion answer key.',
    pages: 10,
    bytes: 272314,
    sha256: '6d182ecf4aee0a771155d8ef418db4b09f4493906063293db36054df74ab4ae3',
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
    bytes: 211166,
    sha256: '8456e1e946acf86aee3cbd3c302cd2c11ed7788ed14815f5365bfa1a33ae73d1',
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
    bytes: 486841,
    sha256: 'a46479fcb57c9a271a191d01799eae22c29a088e0dfac2ac73799af8ad201c19',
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
    bytes: 518290,
    sha256: 'd8dd084bce40c62bd9eec50e7097c53f54282908d2fb937c714f6711bff2242f',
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
    bytes: 405526,
    sha256: '4c3887d5ef4658aa6b8fa128fd14ccabddc44f48388696449b30f7d26c46d822',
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
    bytes: 399501,
    sha256: '0ea5cd5425b48f1bd986f9abde973d7c07f9dbbeadad6a3bcdad2b646f091f95',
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
    bytes: 402655,
    sha256: '26b978853612b2096ed3887b4bbef4e7ae35b0a3d8e3952a39936ccab550770a',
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
    bytes: 382885,
    sha256: '2808b307221281ecae89557ddb49bf1b9831ae66bd10b295c901623d0ed0bc63',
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
