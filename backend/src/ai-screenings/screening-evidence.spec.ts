import type { RequirementMatch } from '../database/schema.js';
import {
  checkEvidence,
  isFoundInResume,
  SHORT_RESUME_WORDS,
  UNSUPPORTED_EVIDENCE,
} from './screening-evidence.js';
import type { ScreeningResult } from './screening-result.js';

/** A normal-length resume, so length alone doesn't flag it. */
const resume = [
  'Maria Santos, Web Developer, Cavite.',
  'EXPERIENCE: Junior Developer, Acme Solutions (June 2023 - present).',
  'Built an Angular 17 and TypeScript dashboard for 300 internal users.',
  'Wrote PostgreSQL queries and stored procedures for monthly reporting.',
  'Daily Git workflow with feature branches and pull requests on GitHub.',
  'EDUCATION: BS Information Technology, De La Salle University-Dasmarinas.',
  'Capstone: an inventory system for a local hardware store with barcode',
  'scanning, low-stock alerts, and printable sales reports for the owner.',
  'SKILLS: TypeScript, JavaScript, Angular, RxJS, PostgreSQL, Git.',
].join('\n');

const result = (matches: RequirementMatch[]): ScreeningResult => ({
  fit_score: 999, // recalculated, so a wrong number here must not survive
  explanation: 'Summary.',
  requirement_matches: matches,
});

describe('isFoundInResume', () => {
  it('accepts quotes and close paraphrases of the resume', () => {
    expect(
      isFoundInResume('Built an Angular 17 and TypeScript dashboard', resume),
    ).toBe(true);
    expect(
      isFoundInResume('Wrote PostgreSQL queries for reporting', resume),
    ).toBe(true);
  });

  it('rejects evidence the resume does not contain', () => {
    expect(
      isFoundInResume(
        'Led a Kubernetes migration at Google for 5 years',
        resume,
      ),
    ).toBe(false);
    expect(isFoundInResume('', resume)).toBe(false);
  });

  it('ignores case, accents, and filler words', () => {
    expect(isFoundInResume('the resume mentions DASMARIÑAS', resume)).toBe(
      true,
    );
  });

  it('works for resumes written in Filipino', () => {
    const tagalog =
      'Gumawa ng mga web application gamit ang Angular at TypeScript.';
    expect(
      isFoundInResume('gumawa ng web application gamit ang Angular', tagalog),
    ).toBe(true);
  });

  it('gives short quotes with nothing to check the benefit of the doubt', () => {
    expect(isFoundInResume('BS IT', resume)).toBe(true);
  });
});

describe('checkEvidence', () => {
  it('keeps backed-up matches and recalculates the score', () => {
    const checked = checkEvidence(
      result([
        {
          requirement: 'Angular',
          match: 'met',
          evidence: 'Built an Angular 17 dashboard',
        },
        {
          requirement: 'SQL',
          match: 'partial',
          evidence: 'Wrote PostgreSQL queries',
        },
        {
          requirement: 'Docker',
          match: 'missing',
          evidence: 'No containers mentioned.',
        },
      ]),
      resume,
    );
    expect(checked.fit_score).toBe(50);
    expect(
      checked.requirement_matches.map((m: RequirementMatch) => m.match),
    ).toEqual(['met', 'partial', 'missing']);
    expect(checked.low_confidence_reason).toBeNull();
  });

  it('does not count matches the resume does not show, and flags them', () => {
    const checked = checkEvidence(
      result([
        {
          requirement: 'Angular',
          match: 'met',
          evidence: 'Built an Angular 17 dashboard',
        },
        {
          requirement: 'Kubernetes',
          match: 'met',
          evidence: 'Ran Kubernetes clusters at scale',
        },
      ]),
      resume,
    );
    expect(checked.fit_score).toBe(50);
    expect(checked.requirement_matches[1]).toEqual({
      requirement: 'Kubernetes',
      match: 'missing',
      evidence: UNSUPPORTED_EVIDENCE,
    });
    expect(checked.low_confidence_reason).toBe(
      "The AI claimed 1 match the resume doesn't show; they weren't counted.",
    );
  });

  it('flags a very short resume even when its matches check out', () => {
    const short = 'Juan Dela Cruz. Knows Angular.';
    expect(short.split(/\s+/).length).toBeLessThan(SHORT_RESUME_WORDS);
    const checked = checkEvidence(
      result([
        { requirement: 'Angular', match: 'partial', evidence: 'Knows Angular' },
      ]),
      short,
    );
    expect(checked.fit_score).toBe(50);
    expect(checked.low_confidence_reason).toBe(
      'The resume is very short, so there was little to judge.',
    );
  });
});
