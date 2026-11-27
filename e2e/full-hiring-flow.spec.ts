import { expect, test } from '@playwright/test';
import {
  buildResumePdf,
  MANAGER,
  RECRUITER,
  signInApplicant,
  signInStaff,
  signOut,
} from './helpers';

/**
 * Full hiring flow (QA full-flow e2e, Sprint "Bug fixes" task): manager
 * creates a posting, an applicant signs up and applies with a resume, AI
 * scoring runs, a recruiter is assigned and adds a note + rating, a manager
 * moves the applicant through the Board, and the applicant sees the status
 * update on My Applications.
 *
 * Two deliberate deviations from the task as written, both confirmed with
 * the team before writing this:
 * 1. "Moves ... to Hired": there is no "Hired" pipeline stage in the app
 *    (stages are Applied/Screening/Interview/Offer/Rejected - "Hired" only
 *    appears in existing tests as an example of an INVALID stage). This
 *    test moves to "Offer", the real final positive stage.
 * 2. "Recruiter ... moves the applicant through the Board": PATCH
 *    /api/applications/:id/stage is manager-only (@Roles('manager')), a
 *    recruiter account gets 403. So the recruiter adds the note/rating
 *    (which actually does require the assignment, proving that gate
 *    works), and the manager performs the Board move.
 *
 * Needs: every migration applied (job_assignments, application_notes,
 * application_ratings tables must exist - see the migration-drift bug found
 * separately), and GEMINI_API_KEY set, since the AI scoring step is one real
 * call to the real Gemini API (free tier). Run with: npm run test:e2e
 */
test('manager posts a role through to the applicant seeing an offer', async ({
  page,
}) => {
  const stamp = Date.now();
  const postingTitle = `QA E2E Web Developer ${stamp}`;
  const applicantFirstName = 'Qa';
  const applicantLastName = `E2e${stamp}`;
  const applicantName = `${applicantFirstName} ${applicantLastName}`;
  const applicantEmail = `qa.e2e.${stamp}@example.com`;
  const applicantPassword = 'ApplicantE2E123!';
  const notePost = `Looks like a solid fit per the automated QA flow (${stamp}).`;

  let jobPostingId: number;
  let applicationId: number;

  await test.step('Manager creates a job posting', async () => {
    await signInStaff(page, MANAGER);
    await page.goto('/postings/new');

    await page.locator('#title').fill(postingTitle);
    await page.locator('#department').fill('Engineering');
    await page.locator('#location').fill('Dasmariñas, Cavite');
    await page
      .locator('#description')
      .fill(
        'Build and maintain internal web applications with the product team.',
      );

    for (const requirement of ['JavaScript', 'SQL', 'Git']) {
      await page.locator('#requirements').fill(requirement);
      await page
        .locator('.req__entry')
        .getByRole('button', { name: 'Add' })
        .click();
    }

    const [response] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().endsWith('/api/job-postings') &&
          res.request().method() === 'POST',
      ),
      page.getByRole('button', { name: 'Publish posting' }).click(),
    ]);
    const body = (await response.json()) as { job_posting: { id: number } };
    jobPostingId = body.job_posting.id;
    expect(jobPostingId).toBeGreaterThan(0);

    await page.waitForURL('**/postings');
    await expect(page.getByText(postingTitle)).toBeVisible();
  });

  await test.step('Manager assigns the recruiter to the posting', async () => {
    const postingItem = page.locator('li.item', { hasText: postingTitle });
    await postingItem
      .getByLabel(`Recruiter to assign to ${postingTitle}`)
      .selectOption({ label: RECRUITER.fullName });
    await postingItem.getByRole('button', { name: 'Assign' }).click();
    await expect(
      postingItem.getByLabel(
        `Remove ${RECRUITER.fullName} from ${postingTitle}`,
      ),
    ).toBeVisible();

    await signOut(page);
  });

  await test.step('Applicant signs up', async () => {
    await page.goto('/careers/register');
    await page.locator('#first_name').fill(applicantFirstName);
    await page.locator('#last_name').fill(applicantLastName);
    await page.locator('#email').fill(applicantEmail);
    await page.locator('#password').fill(applicantPassword);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/careers');
  });

  await test.step('Applicant applies with a resume', async () => {
    await page.goto(`/careers/${jobPostingId}/apply`);

    await page.locator('#full_name').fill(applicantName);
    await page.locator('#email').fill(applicantEmail);

    const resume = buildResumePdf([
      applicantName,
      'EXPERIENCE: Web Developer, Sample Co (2023-present).',
      '- Built features using JavaScript and wrote SQL queries for reporting.',
      '- Used Git daily for version control.',
      'SKILLS: JavaScript, SQL, Git.',
    ]);
    await page
      .locator('#resume')
      .setInputFiles({ name: 'resume.pdf', mimeType: 'application/pdf', buffer: resume });

    const [response] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().endsWith('/api/applications') &&
          res.request().method() === 'POST',
      ),
      page.getByRole('button', { name: 'Submit application' }).click(),
    ]);
    const body = (await response.json()) as {
      application: { id: number };
    };
    applicationId = body.application.id;
    expect(applicationId).toBeGreaterThan(0);

    // Resume upload follows the application POST; wait for it to finish
    // before moving on, so screening always has text to read.
    await page.waitForResponse(
      (res) =>
        res.url().endsWith('/api/resumes') && res.request().method() === 'POST',
    );

    await expect(page.getByText('Application sent')).toBeVisible();
    await page.getByRole('link', { name: 'Track this application' }).click();
    await page.waitForURL('**/careers/applications');
    await expect(page.getByText('Submitted')).toBeVisible();

    await signOut(page);
  });

  await test.step('Manager scores the resume with AI', async () => {
    await signInStaff(page, MANAGER);
    await page.goto(`/applications/${applicationId}`);
    await expect(page.getByText(applicantName)).toBeVisible();

    const [response] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().endsWith('/api/ai-screenings') &&
          res.request().method() === 'POST',
        { timeout: 60_000 },
      ),
      page.getByRole('button', { name: 'Score resume' }).click(),
    ]);
    // A real Gemini call (free tier) - 422 is a legitimate "try again"
    // outcome (busy/quota), not something this test should mask.
    expect(response.status(), 'AI screening should complete').toBe(200);
    await expect(page.getByText(/Meets \d+ of \d+/)).toBeVisible();

    await signOut(page);
  });

  await test.step('Recruiter adds a note and a rating', async () => {
    await signInStaff(page, RECRUITER);
    await page.goto(`/applications/${applicationId}`);

    const reviewsCard = page.locator('section', {
      has: page.getByRole('heading', { name: 'Notes and rating' }),
    });
    await expect(
      reviewsCard.getByText(
        'Only managers and recruiters assigned to this posting',
      ),
    ).toHaveCount(0);

    await reviewsCard.getByLabel('Add a note').fill(notePost);
    await reviewsCard.getByRole('button', { name: 'Post note' }).click();
    await expect(reviewsCard.getByText(notePost)).toBeVisible();

    // The star inputs are visually-hidden radios (screen-reader pattern);
    // check the 4-star one directly instead of clicking its hidden label.
    await reviewsCard
      .locator('input[type="radio"][value="4"]')
      .check({ force: true });
    await expect(reviewsCard.getByRole('button', { name: 'Remove' })).toBeVisible();

    await signOut(page);
  });

  await test.step('Manager moves the applicant to Offer on the Board', async () => {
    await signInStaff(page, MANAGER);
    await page.goto('/applications');
    await page.getByRole('button', { name: 'Board' }).click();
    await page.waitForURL(/\/applications\?view=board/);

    const stageSelect = page.getByLabel(`Stage for ${applicantName}`);
    await expect(stageSelect).toBeVisible();

    const [response] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes(`/api/applications/${applicationId}/stage`) &&
          res.request().method() === 'PATCH',
      ),
      stageSelect.selectOption('Offer'),
    ]);
    expect(response.status()).toBe(200);

    await signOut(page);
  });

  await test.step('Applicant sees the Offer status on My Applications', async () => {
    await signInApplicant(page, { email: applicantEmail, password: applicantPassword });
    await page.goto('/careers/applications');
    const card = page.locator('li.card', { hasText: postingTitle });
    await expect(card.getByText('Offer')).toBeVisible();
  });
});
