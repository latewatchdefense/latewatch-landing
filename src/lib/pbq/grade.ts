import {
  DOMAIN_NAMES,
  DOMAIN_ORDER,
  type AclPart,
  type Answers,
  type DomainId,
  type DomainScore,
  type Drill,
  type DrillGrade,
  type GradeItem,
  type Option,
  type PacketCase,
  type Rule,
} from './types';

export function pickId(...bits: string[]): string {
  return bits.join(':');
}

export function initialAnswers(drill: Drill): Answers {
  const rules: Record<string, Rule[]> = {};
  for (const part of drill.parts) {
    if (part.type === 'acl-builder') {
      rules[part.id] = part.startRules.map((rule) => ({ ...rule }));
    }
  }
  return { pick: {}, rules };
}

export function cloneAnswers(answers: Answers): Answers {
  const rules: Record<string, Rule[]> = {};
  for (const [partId, list] of Object.entries(answers.rules)) {
    rules[partId] = list.map((rule) => ({ ...rule }));
  }
  return { pick: { ...answers.pick }, rules };
}

function optionText(options: Option[], id: string): string {
  if (!id) return 'Not answered';
  return options.find((option) => option.id === id)?.text ?? 'Not answered';
}

function ipToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function matchesEndpoint(ip: string, ruleValue: string): boolean {
  if (ruleValue === 'ANY') return true;
  if (!ruleValue.includes('/')) return ip === ruleValue;
  const [base, bitsText] = ruleValue.split('/');
  const bits = Number(bitsText);
  if (bits <= 0) return true;
  const mask = bits >= 32 ? 0xffffffff : (~0 << (32 - bits)) >>> 0;
  return (ipToInt(ip) & mask) === (ipToInt(base) & mask);
}

export function decidePacket(rules: Rule[], packet: PacketCase): 'ALLOW' | 'DENY' {
  for (const rule of rules) {
    if (rule.proto !== 'IP' && rule.proto !== packet.proto) continue;
    if (!matchesEndpoint(packet.source, rule.source)) continue;
    if (rule.destination !== 'ANY' && rule.destination !== packet.destination) continue;
    if (rule.port !== 'ANY' && rule.port !== packet.port) continue;
    return rule.action === 'ALLOW' ? 'ALLOW' : 'DENY';
  }
  return 'DENY';
}

function rulesEqual(left: Rule[], right: Rule[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((rule, index) => {
    const other = right[index];
    return (
      rule.id === other.id &&
      rule.action === other.action &&
      rule.proto === other.proto &&
      rule.source === other.source &&
      rule.destination === other.destination &&
      rule.port === other.port
    );
  });
}

export function pbqTouched(drill: Drill, answers: Answers): boolean {
  if (Object.values(answers.pick).some((value) => value)) return true;
  for (const part of drill.parts) {
    if (part.type !== 'acl-builder') continue;
    const current = answers.rules[part.id] ?? [];
    if (!rulesEqual(current, part.startRules)) return true;
  }
  return false;
}

function pushItem(items: GradeItem[], item: GradeItem) {
  items.push(item);
}

function gradeAcl(part: AclPart, answers: Answers, items: GradeItem[]) {
  const rules = answers.rules[part.id] ?? [];
  for (const packet of part.cases) {
    const decision = decidePacket(rules, packet);
    pushItem(items, {
      id: pickId(part.id, 'case', packet.id),
      domain: part.domain,
      ok: decision === packet.expect,
      label: packet.label,
      given: `Firewall ${decision}`,
      expected: `Firewall ${packet.expect}`,
      why: packet.why,
      trap: packet.trap,
    });
  }
  for (const row of part.portRows) {
    const given = answers.pick[pickId(part.id, 'port', row.id)] ?? '';
    pushItem(items, {
      id: pickId(part.id, 'port', row.id),
      domain: part.domain,
      ok: given === row.answer,
      label: row.requirement,
      given: optionText(row.options, given),
      expected: optionText(row.options, row.answer),
      why: row.why,
      trap: row.trap,
    });
  }
}

export function gradeDrill(drill: Drill, answers: Answers): DrillGrade {
  const items: GradeItem[] = [];

  for (const part of drill.parts) {
    if (part.type === 'zone-placement') {
      for (const item of part.items) {
        const given = answers.pick[pickId(part.id, item.id)] ?? '';
        const zone = part.zones.find((entry) => entry.id === given);
        const expected = part.zones.find((entry) => entry.id === item.answer);
        pushItem(items, {
          id: pickId(part.id, item.id),
          domain: part.domain,
          ok: given === item.answer,
          label: item.label,
          given: zone ? zone.label : 'Not placed',
          expected: expected?.label ?? item.answer,
          why: item.why,
          trap: item.trap,
        });
      }
    } else if (part.type === 'acl-builder') {
      gradeAcl(part, answers, items);
    } else if (part.type === 'triage') {
      for (const prompt of part.prompts) {
        const given = answers.pick[pickId(part.id, 'prompt', prompt.id)] ?? '';
        pushItem(items, {
          id: pickId(part.id, 'prompt', prompt.id),
          domain: prompt.domain ?? part.domain,
          ok: given === prompt.answer,
          label: prompt.label,
          given: optionText(prompt.options, given),
          expected: optionText(prompt.options, prompt.answer),
          why: prompt.why,
          trap: prompt.trap,
        });
      }
    } else if (part.type === 'match') {
      for (const row of part.rows) {
        for (const field of row.fields) {
          const given = answers.pick[pickId(part.id, row.id, field.id)] ?? '';
          pushItem(items, {
            id: pickId(part.id, row.id, field.id),
            domain: field.domain ?? part.domain,
            ok: given === field.answer,
            label: `${row.title}: ${field.label}`,
            given: optionText(field.options, given),
            expected: optionText(field.options, field.answer),
            why: field.why,
            trap: field.trap,
          });
        }
      }
    }
  }

  const correct = items.filter((item) => item.ok).length;
  const total = items.length;
  const percent = total === 0 ? 0 : Math.round((correct / total) * 100);
  return { items, correct, total, percent, domains: domainScores(items) };
}

export function domainScores(items: GradeItem[]): DomainScore[] {
  const buckets = new Map<DomainId, { earned: number; possible: number }>();
  for (const item of items) {
    const bucket = buckets.get(item.domain) ?? { earned: 0, possible: 0 };
    bucket.possible += 1;
    if (item.ok) bucket.earned += 1;
    buckets.set(item.domain, bucket);
  }
  return DOMAIN_ORDER.filter((id) => buckets.has(id)).map((id) => {
    const bucket = buckets.get(id)!;
    return {
      id,
      name: DOMAIN_NAMES[id],
      earned: bucket.earned,
      possible: bucket.possible,
      percent: bucket.possible === 0 ? 0 : Math.round((bucket.earned / bucket.possible) * 100),
    };
  });
}

function assertOption(options: Option[], answer: string, where: string) {
  if (!options.some((option) => option.id === answer)) {
    throw new Error(`${where} answer "${answer}" is not one of the options`);
  }
  const chosen = options.find((option) => option.id === answer);
  if (chosen && /^cname$/i.test(chosen.text.trim())) {
    throw new Error(`${where} marks CNAME as the correct record. Drill 4 uses A records only.`);
  }
}

export function validateDrill(drill: Drill) {
  if (!/^pbq-\d+$/.test(drill.slug)) throw new Error(`Invalid drill slug: ${drill.slug}`);
  if (!drill.parts.length) throw new Error(`${drill.slug} has no parts`);
  const blob = JSON.stringify(drill);
  if (blob.includes('®') || blob.includes('WATCHTOWER') || blob.includes('tag=')) {
    throw new Error(`${drill.slug} contains forbidden branding or tracking text`);
  }
  const ids = new Set<string>();
  const claim = (id: string) => {
    if (ids.has(id)) throw new Error(`${drill.slug} duplicate id ${id}`);
    ids.add(id);
  };
  for (const part of drill.parts) {
    claim(part.id);
    if (part.type === 'zone-placement') {
      const zones = new Set(part.zones.map((zone) => zone.id));
      for (const item of part.items) {
        claim(item.id);
        if (!zones.has(item.answer)) throw new Error(`${item.label} zone is missing`);
      }
    } else if (part.type === 'acl-builder') {
      for (const rule of part.startRules) {
        claim(rule.id);
        for (const field of ['action', 'proto', 'source', 'destination', 'port'] as const) {
          if (!part.fields[field].includes(rule[field])) {
            throw new Error(`${drill.slug} rule ${rule.id} ${field} is not in the field list`);
          }
        }
      }
      for (const row of part.portRows) {
        claim(row.id);
        assertOption(row.options, row.answer, `${drill.slug} ${row.requirement}`);
      }
    } else if (part.type === 'triage') {
      for (const prompt of part.prompts) {
        claim(prompt.id);
        assertOption(prompt.options, prompt.answer, `${drill.slug} ${prompt.label}`);
      }
    } else if (part.type === 'match') {
      for (const row of part.rows) {
        claim(row.id);
        for (const field of row.fields) {
          claim(`${row.id}:${field.id}`);
          assertOption(field.options, field.answer, `${drill.slug} ${row.title} ${field.label}`);
        }
      }
    } else {
      throw new Error(`${drill.slug} has an unknown part type`);
    }
  }
}
