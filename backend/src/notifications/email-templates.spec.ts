import type { KanbanStage } from '../database/schema.js';
import {
  APPLICANT_STATUS_LABELS,
  isNotifiedStage,
} from './applicant-status.js';
import {
  accountExistsEmail,
  passwordResetEmail,
  applicationReceivedEmail,
  contactTeamEmail,
  escapeHtml,
  MY_APPLICATIONS_PATH,
  offerResponseEmail,
  offerResponseStaffEmail,
  stageChangedEmail,
} from './email-templates.js';

const NL = String.fromCharCode(10);
const details = { fullName: 'Juan Dela Cruz', postingTitle: 'QA Analyst' };

/** Stage, the label the applicant sees, the subject, and a phrase. */
const STAGE_CASES: [KanbanStage, string, string, string][] = [
  [
    'Interview',
    'Interview',
    'Interview invitation: QA Analyst',
    'get to know you',
  ],
  ['Offer', 'Offer', 'Job offer: QA Analyst', 'offer you the QA Analyst role'],
  [
    'Rejected',
    'Closed',
    'Update on your application: QA Analyst',
    'not to move forward',
  ],
];

describe('applicant emails', () => {
  it('confirms a new application with the posting and status', () => {
    const email = applicationReceivedEmail(details);
    expect(email.subject).toBe('Application received: QA Analyst');
    expect(email.text).toContain('Hi Juan Dela Cruz,');
    expect(email.text).toContain('Position: QA Analyst');
    expect(email.text).toContain('Status: Submitted');
    expect(email.html).toContain('>Submitted</span>');
  });

  it.each(STAGE_CASES)(
    'words a move to %s as "%s" for the applicant',
    (stage: KanbanStage, label: string, subject: string, phrase: string) => {
      const email = stageChangedEmail(details, stage);
      expect(email.subject).toBe(subject);
      expect(email.text).toContain(`Status: ${label}`);
      expect(email.text).toContain(phrase);
      expect(email.html).toContain(`>${label}</span>`);
    },
  );

  it('links to My applications when the careers site is known', () => {
    const email = stageChangedEmail(
      { ...details, appUrl: 'https://jobs.example.com/' },
      'Interview',
    );
    const link = `https://jobs.example.com${MY_APPLICATIONS_PATH}`;
    expect(email.html).toContain(`href="${link}"`);
    expect(email.text).toContain(`View your applications: ${link}`);
  });

  it('leaves the link out when the careers site is not known', () => {
    const email = stageChangedEmail(details, 'Offer');
    expect(email.html).not.toContain('href=');
    expect(email.text).not.toContain('View your applications');
  });

  it('lists next steps, except on a rejection', () => {
    expect(stageChangedEmail(details, 'Interview').text).toContain(
      'What happens next:',
    );
    expect(stageChangedEmail(details, 'Rejected').text).not.toContain(
      'What happens next',
    );
  });

  it('does not show internal stage names like Screening as they are', () => {
    expect(APPLICANT_STATUS_LABELS.Applied).toBe('Submitted');
    expect(APPLICANT_STATUS_LABELS.Screening).toBe('Under review');
  });

  it('only emails about Interview, Offer, and Rejected', () => {
    expect(isNotifiedStage('Interview')).toBe(true);
    expect(isNotifiedStage('Offer')).toBe(true);
    expect(isNotifiedStage('Rejected')).toBe(true);
    expect(isNotifiedStage('Applied')).toBe(false);
    expect(isNotifiedStage('Screening')).toBe(false);
    // The applicant declined the offer themselves; no email needed.
    expect(isNotifiedStage('Declined')).toBe(false);
  });

  it('escapes names and titles in the HTML only', () => {
    const email = applicationReceivedEmail({
      fullName: '<script>alert(1)</script>',
      postingTitle: 'R&D "Lead"',
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.html).toContain('R&amp;D &quot;Lead&quot;');
    expect(email.text).toContain('R&D "Lead"');
  });

  it('escapes every HTML special character', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    );
  });

  it('confirms an accepted offer with the onboarding next steps', () => {
    const email = offerResponseEmail(details, 'accepted');
    expect(email.subject).toBe('Offer accepted: QA Analyst');
    expect(email.text).toContain('Status: Offer accepted');
    expect(email.text).toContain('start date');
  });

  it('confirms a declined offer without next steps', () => {
    const email = offerResponseEmail(details, 'declined');
    expect(email.subject).toBe('Offer declined: QA Analyst');
    expect(email.text).toContain('Status: Offer declined');
    expect(email.text).not.toContain('What happens next');
  });

  it('confirms a decline the team recorded for the applicant', () => {
    const email = offerResponseEmail(details, 'declined', true);
    expect(email.subject).toBe('Offer declined: QA Analyst');
    expect(email.text).toContain('As you told the hiring team');
    expect(email.text).not.toContain('You declined the offer');
  });

  it("tells the hiring team, linking to the applicant's profile", () => {
    const email = offerResponseStaffEmail(
      {
        ...details,
        appUrl: 'https://jobs.example.com',
        applicationId: 42,
        staffName: 'Maria',
      },
      'accepted',
    );
    expect(email.subject).toBe('Juan Dela Cruz accepted the offer: QA Analyst');
    expect(email.text).toContain('Hi Maria,');
    expect(email.html).toContain(
      'href="https://jobs.example.com/applications/42"',
    );
    expect(email.html).toContain('Open the applicant');
  });

  it("forwards an applicant's message to the team, escaped, with reply info", () => {
    const email = contactTeamEmail({
      ...details,
      applicationId: 42,
      staffName: 'Maria',
      applicantEmail: 'juan@example.com',
      status: 'Offer accepted',
      message: 'Can I start on <b>Jan 5</b>?' + NL + 'Thanks!',
    });
    expect(email.subject).toBe('Message from Juan Dela Cruz: QA Analyst');
    expect(email.text).toContain(
      '> Can I start on <b>Jan 5</b>?' + NL + '> Thanks!',
    );
    expect(email.text).toContain('juan@example.com');
    expect(email.html).toContain('&lt;b&gt;Jan 5&lt;/b&gt;');
    expect(email.html).not.toContain('<b>Jan 5</b>');
  });
});

describe('accountExistsEmail', () => {
  it('points the owner to a password reset, with no secret link', () => {
    const email = accountExistsEmail({
      firstName: 'Ana',
      email: 'ana@example.com',
      appUrl: 'https://talentflow.example',
    });
    expect(email.subject).toBe('You already have a TalentFlow account');
    expect(email.html).toContain('https://talentflow.example/forgot-password');
    expect(email.text).not.toContain('token=');
  });
});

describe('passwordResetEmail', () => {
  const reset = (isStaff?: boolean) =>
    passwordResetEmail({
      firstName: 'Ana',
      email: 'ana@example.com',
      token: 'abc',
      minutes: 30,
      appUrl: 'https://talentflow.example',
      isStaff,
    }).html;

  it('marks staff links, so the page offers the staff sign-in', () => {
    expect(reset(true)).toContain('/reset-password?token=abc&amp;from=staff');
    expect(reset()).not.toContain('from=staff');
  });
});
