import type { RequirementMatch } from '../database/schema.js';
import { fitScore, type ScreeningResult } from './screening-result.js';

/**
 * Checks Gemini's answer against the resume itself (WBS 5.1.2.1). A match
 * only counts when its evidence can be found in the resume, so a made-up
 * skill or job can't raise the score. Also flags screenings that rest on
 * too little to trust.
 */

/** Below this many words there is too little to judge fairly. */
export const SHORT_RESUME_WORDS = 60;

/** Share of an evidence quote's words that must appear in the resume. */
const MIN_WORDS_FOUND = 0.5;

/** Shown in place of evidence that wasn't found in the resume. */
export const UNSUPPORTED_EVIDENCE =
  'Not counted: the AI gave no line from the resume that shows this.';

/** Common words that say nothing about whether a quote is real. */
const FILLER_WORDS = new Set([
  'and',
  'the',
  'for',
  'with',
  'from',
  'that',
  'this',
  'was',
  'were',
  'are',
  'has',
  'have',
  'had',
  'uses',
  'using',
  'used',
  'into',
  'also',
  'via',
  'per',
  'resume',
  'mentions',
  'mentioned',
  'lists',
  'listed',
  'shows',
  'states',
  'applicant',
  'candidate',
]);

export type CheckedScreening = ScreeningResult & {
  /** Why staff should double-check this score; null when it looks solid. */
  low_confidence_reason: string | null;
};

/** Lowercase, no accents, split into words of letters and digits. */
function words(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter(Boolean);
}

/**
 * True when enough of the quote's meaningful words are in the resume. A
 * quote with no meaningful words (like "BS IT") can't be checked, so it is
 * given the benefit of the doubt.
 */
export function isFoundInResume(evidence: string, resumeText: string): boolean {
  const resume = new Set(words(resumeText));
  const meaningful = words(evidence).filter(
    (w: string) => w.length >= 3 && !FILLER_WORDS.has(w),
  );
  if (!meaningful.length) return evidence.trim() !== '';
  const found = meaningful.filter((w: string) => resume.has(w)).length;
  return found / meaningful.length >= MIN_WORDS_FOUND;
}

/**
 * Turns "met" or "partial" answers whose evidence isn't in the resume into
 * "missing", works the score out again, and says when the result should be
 * double-checked.
 */
export function checkEvidence(
  result: ScreeningResult,
  resumeText: string,
): CheckedScreening {
  let unsupported = 0;
  const requirement_matches = result.requirement_matches.map(
    (m: RequirementMatch): RequirementMatch => {
      const isClaimed = m.match !== 'missing';
      if (!isClaimed || isFoundInResume(m.evidence, resumeText)) return m;
      unsupported++;
      return { ...m, match: 'missing', evidence: UNSUPPORTED_EVIDENCE };
    },
  );
  return {
    ...result,
    fit_score: fitScore(requirement_matches),
    requirement_matches,
    low_confidence_reason: lowConfidenceReason(resumeText, unsupported),
  };
}

function lowConfidenceReason(
  resumeText: string,
  unsupported: number,
): string | null {
  if (words(resumeText).length < SHORT_RESUME_WORDS) {
    return 'The resume is very short, so there was little to judge.';
  }
  if (unsupported > 0) {
    const what = unsupported === 1 ? '1 match' : `${unsupported} matches`;
    return `The AI claimed ${what} the resume doesn't show; they weren't counted.`;
  }
  return null;
}
