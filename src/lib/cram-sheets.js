/**
 * Shared cram-sheet checks for the Astro pages and scripts/build-worker.mjs.
 * Incomplete sheets must fail the build so they cannot ship.
 */

const SLUG_PATTERN = /^[a-z0-9-]+$/;
const FILE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

function slugOf(sheet) {
  return String(sheet?.slug ?? '')
    .trim()
    .toLowerCase();
}

function missingText(value) {
  return value == null || String(value).trim() === '';
}

export function assertCompleteCramSheets(sheets) {
  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw new Error('src/data/cram-sheets.json must be a non-empty array');
  }

  const seen = new Set();

  for (const sheet of sheets) {
    const slug = slugOf(sheet);

    if (!SLUG_PATTERN.test(slug)) {
      throw new Error(`Invalid cram sheet slug: ${sheet?.slug}`);
    }

    if (seen.has(slug)) {
      throw new Error(`Duplicate cram sheet slug: ${slug}`);
    }
    seen.add(slug);

    if (missingText(sheet?.code)) {
      throw new Error(`Cram sheet ${slug} is missing code`);
    }

    if (missingText(sheet?.title)) {
      throw new Error(`Cram sheet ${slug} is missing title`);
    }

    if (!Array.isArray(sheet?.exams) || sheet.exams.length === 0 || sheet.exams.some(missingText)) {
      throw new Error(`Cram sheet ${slug} is missing exams`);
    }

    if (sheet?.pages == null || sheet.pages === '') {
      throw new Error(`Cram sheet ${slug} is missing pages`);
    }

    if (!Number.isInteger(sheet.pages) || sheet.pages < 1) {
      throw new Error(`Cram sheet ${slug} has invalid pages`);
    }

    if (missingText(sheet?.summary)) {
      throw new Error(`Cram sheet ${slug} is missing summary`);
    }

    if (missingText(sheet?.pdfFileId)) {
      throw new Error(`Cram sheet ${slug} is missing pdfFileId`);
    }

    if (!FILE_ID_PATTERN.test(String(sheet.pdfFileId).trim())) {
      throw new Error(`Invalid pdfFileId for ${slug}`);
    }
  }

  return sheets;
}

export function formatExamList(exams) {
  if (!Array.isArray(exams) || exams.length === 0) return '';
  if (exams.length === 1) return exams[0];
  if (exams.length === 2) return `${exams[0]} & ${exams[1]}`;
  return `${exams.slice(0, -1).join(', ')} & ${exams[exams.length - 1]}`;
}

export function isSecurityPlusSheet(sheet) {
  return Array.isArray(sheet?.exams) && sheet.exams.some((exam) => String(exam).startsWith('SY0-'));
}

export function isCysaSheet(sheet) {
  return Array.isArray(sheet?.exams) && sheet.exams.includes('CS0-004');
}
