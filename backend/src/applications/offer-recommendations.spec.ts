import {
  offerRecommendedEmail,
  recommendationDecidedEmail,
} from '../notifications/email-templates.js';

const base = {
  fullName: 'Paula Mitchel Ng',
  postingTitle: 'Web Developer',
  appUrl: 'https://jobs.example.com',
  applicationId: 11,
};

describe('offer recommendation emails (staff only)', () => {
  it('asks a manager to review, with the recruiter’s reason', () => {
    const email = offerRecommendedEmail({
      ...base,
      staffName: 'Maria',
      recruiterName: 'Juan Reyes',
      note: 'Strong interview; can start in January.',
    });
    expect(email.subject).toBe(
      'Offer to approve: Paula Mitchel Ng for Web Developer',
    );
    expect(email.text).toContain('Hi Maria,');
    expect(email.text).toContain('> Strong interview; can start in January.');
    expect(email.text).toContain("hasn't been told anything yet");
    expect(email.html).toContain(
      'href="https://jobs.example.com/applications/11"',
    );
  });

  it('tells the recruiter it was approved', () => {
    const email = recommendationDecidedEmail({
      ...base,
      staffName: 'Juan',
      managerName: 'Maria Santos',
      isApproved: true,
      reason: null,
      next: null,
    });
    expect(email.subject).toBe(
      'Offer approved: Paula Mitchel Ng for Web Developer',
    );
    expect(email.text).toContain('has been sent the offer');
  });

  it('tells the recruiter why not, and where the applicant is now', () => {
    const kept = recommendationDecidedEmail({
      ...base,
      staffName: 'Juan',
      managerName: 'Maria Santos',
      isApproved: false,
      reason: 'Let’s do a second interview first.',
      next: 'interview',
    });
    expect(kept.subject).toBe(
      'Offer not approved: Paula Mitchel Ng for Web Developer',
    );
    expect(kept.text).toContain('stays at Interview');
    expect(kept.text).toContain('> Let’s do a second interview first.');

    const rejected = recommendationDecidedEmail({
      ...base,
      staffName: 'Juan',
      managerName: 'Maria Santos',
      isApproved: false,
      reason: null,
      next: 'rejected',
    });
    expect(rejected.text).toContain('moved to Rejected and emailed');
  });
});
