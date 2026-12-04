import type { KanbanStage, OfferResponse } from '../database/schema.js';
import {
  APPLICANT_STATUS_LABELS,
  OFFER_ACCEPTED_LABEL,
} from './applicant-status.js';

/** A ready-to-send email: HTML for mail apps, plain text as a fallback. */
export type EmailContent = {
  subject: string;
  html: string;
  text: string;
};

/** Who the email is for and which posting it is about. */
export type EmailDetails = {
  fullName: string;
  postingTitle: string;
  /**
   * The careers site, e.g. https://talentflow.example.com. When set, the
   * email links to the applicant's My applications page.
   */
  appUrl?: string;
};

/** Where the button in every email goes, under `appUrl`. */
export const MY_APPLICATIONS_PATH = '/careers/applications';

/** Where the staff email's button goes: the applicant's profile. */
export const applicantProfilePath = (applicationId: number): string =>
  `/applications/${applicationId}`;

/** One row in an email's details box; `href` makes the value a link. */
export type EmailFact = { label: string; value: string; href?: string };

/** What one email says, before it is laid out as HTML and plain text. */
type EmailCopy = {
  subject: string;
  /** Short line shown before the email is opened. */
  preview: string;
  heading: string;
  status: string;
  tone: Tone;
  paragraphs: string[];
  /** "What happens next", as a short list. Left out when empty. */
  nextSteps: string[];
  /** Someone's own words, shown in a quote box after the paragraphs. */
  quote?: string;
  /** Label and value rows, e.g. When / Where, shown after the paragraphs. */
  facts?: EmailFact[];
  /** The button; defaults to the applicant's My applications page. */
  button?: { label: string; path: string };
  /** The line under the card; defaults to "You applied for…". */
  footer?: string;
  /** Who the email greets; defaults to the applicant. */
  greeting?: string;
  /** The label over the box with `postingTitle`; defaults to "Position". */
  boxLabel?: string;
  signOff?: string[];
};

/** Colours for the status badge: [text, background]. */
enum Tone {
  NEUTRAL = 'neutral',
  GOOD = 'good',
  BEST = 'best',
  CLOSED = 'closed',
}

const TONE_COLORS: Record<Tone, [string, string]> = {
  [Tone.NEUTRAL]: ['#5b2ee5', '#efeafe'],
  [Tone.GOOD]: ['#b45309', '#fef3c7'],
  [Tone.BEST]: ['#047857', '#d1fae5'],
  [Tone.CLOSED]: ['#475467', '#f2f4f7'],
};

/** The copy for each stage that sends an email. */
const STAGE_COPY: Partial<
  Record<KanbanStage, (posting: string) => Omit<EmailCopy, 'status'>>
> = {
  Interview: (posting: string) => ({
    subject: `Interview invitation: ${posting}`,
    preview: `The hiring team would like to interview you for ${posting}.`,
    heading: "You're invited to an interview",
    tone: Tone.GOOD,
    paragraphs: [
      `Good news: the hiring team reviewed your application for ${posting} and would like to get to know you better.`,
    ],
    nextSteps: [
      'A member of the team will contact you soon to set a date and time.',
      'Keep an eye on this inbox, and check your spam folder just in case.',
    ],
  }),
  Offer: (posting: string) => ({
    subject: `Job offer: ${posting}`,
    preview: `Congratulations! You have an offer for ${posting}.`,
    heading: 'Congratulations, you have an offer!',
    tone: Tone.BEST,
    paragraphs: [
      `The hiring team would like to offer you the ${posting} role. Thank you for the time you put into the process.`,
    ],
    nextSteps: [
      'The team will contact you soon with the details of the offer.',
      'Reply to them with any questions before you decide.',
    ],
  }),
  Rejected: (posting: string) => ({
    subject: `Update on your application: ${posting}`,
    preview: `An update on your application for ${posting}.`,
    heading: 'An update on your application',
    tone: Tone.CLOSED,
    paragraphs: [
      `Thank you for applying for ${posting} and for the time you spent on your application.`,
      'After careful review, the team has decided not to move forward with your application for this role.',
      'We encourage you to apply again for other roles that match your skills.',
    ],
    nextSteps: [],
  }),
};

const SIGN_OFF = ['Best regards,', 'The TalentFlow hiring team'];

/** Stops names or titles from being read as HTML. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Sent right after an application is submitted. */
export function applicationReceivedEmail(details: EmailDetails): EmailContent {
  const posting = details.postingTitle;
  return render(details, {
    subject: `Application received: ${posting}`,
    preview: `Thanks for applying for ${posting}.`,
    heading: 'We received your application',
    status: APPLICANT_STATUS_LABELS.Applied,
    tone: Tone.NEUTRAL,
    paragraphs: [
      `Thank you for applying for ${posting}. Your application is in, and the hiring team will review it.`,
    ],
    nextSteps: [
      'The team reviews every application. This can take a few days.',
      "We'll email you here when your application moves forward.",
    ],
  });
}

/** Sent when an application moves to a stage the applicant should know. */
export function stageChangedEmail(
  details: EmailDetails,
  stage: KanbanStage,
): EmailContent {
  const status = APPLICANT_STATUS_LABELS[stage];
  const copy = STAGE_COPY[stage]?.(details.postingTitle) ?? {
    subject: `Application update: ${details.postingTitle}`,
    preview: `An update on your application for ${details.postingTitle}.`,
    heading: 'An update on your application',
    tone: Tone.NEUTRAL,
    paragraphs: [
      `There is an update on your application for ${details.postingTitle}.`,
    ],
    nextSteps: [],
  };
  return render(details, { ...copy, status });
}

/** Sent to the applicant after they answer their offer. */
export function offerResponseEmail(
  details: EmailDetails,
  response: OfferResponse,
  /** True when the team recorded the answer the applicant gave them. */
  byTeam = false,
): EmailContent {
  const posting = details.postingTitle;
  if (response === 'accepted') {
    return render(details, {
      subject: `Offer accepted: ${posting}`,
      preview: `You accepted the offer for ${posting}. Here's what happens next.`,
      heading: 'Welcome aboard!',
      status: OFFER_ACCEPTED_LABEL,
      tone: Tone.BEST,
      paragraphs: [
        `Thank you for accepting the offer for ${posting}. The hiring team has been told, and we're excited to have you join.`,
      ],
      nextSteps: [
        'The team will email you within a few working days about your start date.',
        "They'll also tell you which documents to prepare for onboarding, such as IDs and government numbers.",
        'If you have questions before then, reply to their email.',
      ],
    });
  }
  if (byTeam) {
    return render(details, {
      subject: `Offer declined: ${posting}`,
      preview: `We recorded that you declined the offer for ${posting}.`,
      heading: 'Your answer is recorded',
      status: APPLICANT_STATUS_LABELS.Declined,
      tone: Tone.CLOSED,
      paragraphs: [
        `As you told the hiring team, we've recorded that you declined the offer for ${posting}. Thank you for the time you gave to the process.`,
        "If that's not right, contact the hiring team as soon as you can.",
        "You're welcome to apply for other roles on our careers site.",
      ],
      nextSteps: [],
    });
  }
  return render(details, {
    subject: `Offer declined: ${posting}`,
    preview: `You declined the offer for ${posting}.`,
    heading: 'You declined the offer',
    status: APPLICANT_STATUS_LABELS.Declined,
    tone: Tone.CLOSED,
    paragraphs: [
      `We've let the hiring team know that you declined the offer for ${posting}. Thank you for the time you gave to the process.`,
      'If you declined by mistake, contact the hiring team as soon as you can.',
      "You're welcome to apply for other roles on our careers site.",
    ],
    nextSteps: [],
  });
}

/** Who answered which offer, for the hiring team's email. */
export type OfferResponseStaffDetails = EmailDetails & {
  applicationId: number;
  /** The staff member the email is addressed to. */
  staffName: string;
};

/** Tells the hiring team that an applicant accepted or declined. */
export function offerResponseStaffEmail(
  details: OfferResponseStaffDetails,
  response: OfferResponse,
): EmailContent {
  const { fullName, postingTitle, applicationId, staffName } = details;
  const isAccepted = response === 'accepted';
  return render(details, {
    subject: `${fullName} ${isAccepted ? 'accepted' : 'declined'} the offer: ${postingTitle}`,
    preview: `${fullName} ${isAccepted ? 'accepted' : 'declined'} the ${postingTitle} offer.`,
    heading: isAccepted
      ? `${fullName} accepted the offer`
      : `${fullName} declined the offer`,
    status: isAccepted
      ? OFFER_ACCEPTED_LABEL
      : APPLICANT_STATUS_LABELS.Declined,
    tone: isAccepted ? Tone.BEST : Tone.CLOSED,
    greeting: `Hi ${staffName},`,
    paragraphs: isAccepted
      ? [
          `${fullName} accepted the offer for ${postingTitle} on TalentFlow. They have been told to expect an email from the team about their start date and onboarding documents.`,
        ]
      : [
          `${fullName} declined the offer for ${postingTitle}. The application has moved to Declined and is out of the pipeline.`,
        ],
    nextSteps: isAccepted
      ? [
          'Email them with their start date and the documents to bring.',
          'Close the posting when the role is filled.',
        ]
      : [
          'Look at other strong applicants for this posting.',
          'A manager can reopen the application if they change their mind.',
        ],
    button: {
      label: 'Open the applicant',
      path: applicantProfilePath(applicationId),
    },
    footer: `You're getting this email because you're on the hiring team for ${postingTitle}.`,
    signOff: ['TalentFlow'],
  });
}

/** An applicant's message to the hiring team, for one staff member. */
export type ContactTeamDetails = OfferResponseStaffDetails & {
  applicantEmail: string;
  message: string;
  /** The status the applicant sees, e.g. "Offer accepted". */
  status: string;
};

/** Forwards an applicant's message; replying goes straight to them. */
export function contactTeamEmail(details: ContactTeamDetails): EmailContent {
  const { fullName, postingTitle, applicationId, staffName } = details;
  return render(details, {
    subject: `Message from ${fullName}: ${postingTitle}`,
    preview: details.message.slice(0, 120),
    heading: `${fullName} sent the hiring team a message`,
    status: details.status,
    tone: Tone.NEUTRAL,
    greeting: `Hi ${staffName},`,
    paragraphs: [],
    quote: details.message,
    nextSteps: [
      `Reply to this email to answer ${fullName} directly (${details.applicantEmail}).`,
    ],
    button: {
      label: 'Open the applicant',
      path: applicantProfilePath(applicationId),
    },
    footer: `You're getting this email because you're on the hiring team for ${postingTitle}.`,
    signOff: ['TalentFlow'],
  });
}

function render(details: EmailDetails, copy: EmailCopy): EmailContent {
  const link = appLink(
    details.appUrl,
    copy.button?.path ?? MY_APPLICATIONS_PATH,
  );
  return {
    subject: copy.subject,
    html: html(details, copy, link),
    text: plainText(details, copy, link),
  };
}

function appLink(appUrl: string | undefined, path: string): string | null {
  const base = appUrl?.trim().replace(/\/+$/, '');
  return base ? `${base}${path}` : null;
}

function plainText(
  { fullName, postingTitle }: EmailDetails,
  copy: EmailCopy,
  link: string | null,
): string {
  const parts = [
    copy.greeting ?? `Hi ${fullName},`,
    copy.heading,
    `${copy.boxLabel ?? 'Position'}: ${postingTitle}`,
    `Status: ${copy.status}`,
    ...copy.paragraphs,
  ];
  if (copy.facts?.length) {
    parts.push(
      copy.facts
        .map((f: EmailFact) => `${f.label}: ${f.value}`)
        .join(String.fromCharCode(10)),
    );
  }
  if (copy.quote) {
    parts.push(
      copy.quote
        .split('\n')
        .map((line: string) => `> ${line}`)
        .join('\n'),
    );
  }
  if (copy.nextSteps.length) {
    parts.push(
      ['What happens next:', ...copy.nextSteps.map((s) => `- ${s}`)].join('\n'),
    );
  }
  if (link) {
    parts.push(`${copy.button?.label ?? 'View your applications'}: ${link}`);
  }
  parts.push((copy.signOff ?? SIGN_OFF).join('\n'));
  return parts.join('\n\n');
}

/*
 * Mail apps ignore stylesheets and many ignore flexbox, so the layout is
 * tables with inline styles. Colours match the app (--tf-accent, --tf-ink,
 * --tf-bg, --tf-line).
 */
const ACCENT = '#5b2ee5';
const INK = '#1a1530';
const INK_SOFT = '#3d3658';
const MUTED = '#6b6585';
const BG = '#f4f3fb';
const LINE = '#eceaf4';
const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function html(
  { fullName, postingTitle }: EmailDetails,
  copy: EmailCopy,
  link: string | null,
): string {
  const e = escapeHtml;
  const [badgeInk, badgeBg] = TONE_COLORS[copy.tone];
  const p = (text: string) =>
    `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${INK_SOFT}">${e(text)}</p>`;

  const nextSteps = copy.nextSteps.length
    ? `<tr><td style="padding:4px 32px 8px">
        <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:${MUTED}">What happens next</p>
        <ul style="margin:0 0 14px;padding-left:20px;font-size:15px;line-height:1.6;color:${INK_SOFT}">
          ${copy.nextSteps.map((s) => `<li style="margin:0 0 6px">${e(s)}</li>`).join('')}
        </ul>
      </td></tr>`
    : '';

  const button = link
    ? `<tr><td style="padding:8px 32px 28px">
        <a href="${e(link)}" style="display:inline-block;padding:12px 22px;border-radius:10px;background:${ACCENT};color:#ffffff;font-size:15px;font-weight:600;text-decoration:none">${e(copy.button?.label ?? 'View your applications')}</a>
      </td></tr>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${e(copy.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${BG};${FONT}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${e(copy.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG}">
  <tr><td align="center" style="padding:32px 16px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
      <tr><td style="padding:0 4px 16px;font-size:20px;font-weight:700;color:${ACCENT};${FONT}">TalentFlow</td></tr>
      <tr><td style="background:#ffffff;border:1px solid ${LINE};border-radius:16px;${FONT}">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="height:6px;background:${ACCENT};border-radius:16px 16px 0 0;font-size:0;line-height:0">&nbsp;</td></tr>
          <tr><td style="padding:28px 32px 8px">
            <p style="margin:0 0 6px;font-size:15px;color:${MUTED}">${e(copy.greeting ?? `Hi ${fullName},`)}</p>
            <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:${INK}">${e(copy.heading)}</h1>
          </td></tr>
          <tr><td style="padding:0 32px 20px">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};border-radius:12px">
              <tr>
                <td style="padding:14px 16px">
                  <p style="margin:0 0 2px;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:${MUTED}">${e(copy.boxLabel ?? 'Position')}</p>
                  <p style="margin:0;font-size:16px;font-weight:600;color:${INK}">${e(postingTitle)}</p>
                </td>
                <td align="right" style="padding:14px 16px;white-space:nowrap">
                  <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:${badgeBg};color:${badgeInk};font-size:13px;font-weight:700">${e(copy.status)}</span>
                </td>
              </tr>
            </table>
          </td></tr>
          <tr><td style="padding:0 32px 4px">${copy.paragraphs.map(p).join('')}</td></tr>
          ${
            copy.facts?.length
              ? `<tr><td style="padding:0 32px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:12px">${copy.facts
                  .map(
                    (f: EmailFact) =>
                      `<tr><td style="padding:10px 16px;width:90px;vertical-align:top;font-size:13px;font-weight:700;color:${MUTED}">${e(f.label)}</td><td style="padding:10px 16px;font-size:15px;line-height:1.5;color:${INK}">${
                        f.href
                          ? `<a href="${e(f.href)}" style="color:${ACCENT};font-weight:600">${e(f.value)}</a>`
                          : e(f.value)
                      }</td></tr>`,
                  )
                  .join('')}</table></td></tr>`
              : ''
          }
          ${
            copy.quote
              ? `<tr><td style="padding:0 32px 18px"><div style="padding:14px 16px;border-left:4px solid ${ACCENT};border-radius:8px;background:${BG};font-size:15px;line-height:1.6;color:${INK};white-space:pre-wrap">${e(copy.quote)}</div></td></tr>`
              : ''
          }
          ${nextSteps}
          ${button}
          <tr><td style="padding:0 32px 28px">
            <p style="margin:0;font-size:15px;line-height:1.6;color:${INK_SOFT}">${(copy.signOff ?? SIGN_OFF).map(e).join('<br>')}</p>
          </td></tr>
        </table>
      </td></tr>
      <tr><td style="padding:16px 4px 0;font-size:12px;line-height:1.5;color:${MUTED};${FONT}">
        ${e(copy.footer ?? `You're getting this email because you applied for ${postingTitle} through TalentFlow.`)}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

/** What changed about an interview, for its email. */
export type InterviewEmailKind = 'scheduled' | 'rescheduled' | 'cancelled';

/** The interview as the email describes it. */
export type InterviewEmailDetails = EmailDetails & {
  /** "Tue, Dec 9, 2026 · 2:00 PM – 3:00 PM (PH time)". */
  when: string;
  mode: 'in_person' | 'online';
  location: string | null;
  meetingUrl: string | null;
  notes: string | null;
};

/** Tells the applicant about their interview: new, moved, or called off. */
export function interviewEmail(
  details: InterviewEmailDetails,
  kind: InterviewEmailKind,
): EmailContent {
  const posting = details.postingTitle;
  const facts: EmailFact[] = [{ label: 'When', value: details.when }];
  if (details.mode === 'online' && details.meetingUrl) {
    facts.push({
      label: 'Where',
      value: 'Online (join link)',
      href: details.meetingUrl,
    });
  } else if (details.location) {
    facts.push({ label: 'Where', value: details.location });
  }
  if (details.notes && kind !== 'cancelled') {
    facts.push({ label: 'Notes', value: details.notes });
  }

  if (kind === 'cancelled') {
    return render(details, {
      subject: `Interview cancelled: ${posting}`,
      preview: `Your interview for ${posting} on ${details.when} is cancelled.`,
      heading: 'Your interview is cancelled',
      status: APPLICANT_STATUS_LABELS.Interview,
      tone: Tone.CLOSED,
      paragraphs: [
        `The hiring team cancelled your interview for ${posting}. Your application is still open, and they'll be in touch about what's next.`,
      ],
      facts,
      nextSteps: [],
    });
  }
  const isNew = kind === 'scheduled';
  return render(details, {
    subject: isNew
      ? `Interview scheduled: ${posting}`
      : `Interview moved: ${posting}`,
    preview: `${details.when}. ${isNew ? 'Add it to your calendar.' : 'Here is the new time.'}`,
    heading: isNew ? 'Your interview is scheduled' : 'Your interview has moved',
    status: APPLICANT_STATUS_LABELS.Interview,
    tone: Tone.GOOD,
    paragraphs: [
      isNew
        ? `Good news: the hiring team would like to interview you for ${posting}. Here are the details.`
        : `The hiring team changed your interview for ${posting}. Here are the new details.`,
    ],
    facts,
    nextSteps: [
      'Open the attached calendar file to add it to your calendar.',
      details.mode === 'online'
        ? 'Test your camera, microphone, and the link a few minutes early.'
        : 'Arrive about 10 minutes early and bring a valid ID.',
      "If the time doesn't work, reply to the team as soon as you can.",
    ],
  });
}

/** A recruiter's offer recommendation, for one manager. */
export type RecommendationDetails = EmailDetails & {
  applicationId: number;
  staffName: string;
  recruiterName: string;
  note: string;
};

/** Asks a manager to approve an offer. The applicant isn't told. */
export function offerRecommendedEmail(
  details: RecommendationDetails,
): EmailContent {
  const { fullName, postingTitle, recruiterName } = details;
  return render(details, {
    subject: `Offer to approve: ${fullName} for ${postingTitle}`,
    preview: `${recruiterName} recommends making ${fullName} an offer.`,
    heading: `${recruiterName} recommends an offer`,
    status: 'Waiting for you',
    tone: Tone.NEUTRAL,
    greeting: `Hi ${details.staffName},`,
    paragraphs: [
      `${recruiterName} recommends making ${fullName} an offer for ${postingTitle}. ${fullName} hasn't been told anything yet.`,
    ],
    quote: details.note,
    nextSteps: [
      'Approve it to send the offer email to the applicant.',
      'Or don’t approve it, and keep them at Interview or move them to Rejected.',
    ],
    button: {
      label: 'Review the recommendation',
      path: applicantProfilePath(details.applicationId),
    },
    footer: `You're getting this email because you're a recruitment manager on TalentFlow.`,
    signOff: ['TalentFlow'],
  });
}

/** Tells the recruiter what the manager decided. */
export type RecommendationDecisionDetails = EmailDetails & {
  applicationId: number;
  staffName: string;
  managerName: string;
  isApproved: boolean;
  reason: string | null;
  /** Where the applicant is now, when not approved. */
  next: 'interview' | 'rejected' | null;
};

export function recommendationDecidedEmail(
  details: RecommendationDecisionDetails,
): EmailContent {
  const { fullName, postingTitle, managerName, isApproved } = details;
  const paragraphs = isApproved
    ? [
        `${managerName} approved your recommendation. ${fullName} has been sent the offer for ${postingTitle} and can accept or decline it.`,
      ]
    : [
        `${managerName} didn't approve your offer recommendation for ${fullName} (${postingTitle}).`,
        details.next === 'rejected'
          ? `${fullName} was moved to Rejected and emailed.`
          : `${fullName} stays at Interview. You can recommend them again later.`,
      ];
  return render(details, {
    subject: isApproved
      ? `Offer approved: ${fullName} for ${postingTitle}`
      : `Offer not approved: ${fullName} for ${postingTitle}`,
    preview: paragraphs[0],
    heading: isApproved
      ? 'Your recommendation was approved'
      : 'Your recommendation wasn’t approved',
    status: isApproved ? 'Approved' : 'Not approved',
    tone: isApproved ? Tone.BEST : Tone.CLOSED,
    greeting: `Hi ${details.staffName},`,
    paragraphs,
    ...(details.reason && { quote: details.reason }),
    nextSteps: [],
    button: {
      label: 'Open the applicant',
      path: applicantProfilePath(details.applicationId),
    },
    footer: `You're getting this email because you recommended this applicant on TalentFlow.`,
    signOff: ['TalentFlow'],
  });
}

/** Where a password reset link goes; the token rides in the query string. */
export const RESET_PASSWORD_PATH = '/reset-password';

export type PasswordResetDetails = {
  firstName: string;
  email: string;
  token: string;
  minutes: number;
  appUrl?: string;
  /** Staff land on a page that points to the staff sign-in. */
  isStaff?: boolean;
};

/** "Reset your password" with a link that works once, for a short time. */
export function passwordResetEmail(
  details: PasswordResetDetails,
): EmailContent {
  return render(
    {
      fullName: details.firstName,
      postingTitle: details.email,
      appUrl: details.appUrl,
    },
    {
      subject: 'Reset your TalentFlow password',
      preview: 'Use this link to choose a new password.',
      heading: 'Reset your password',
      boxLabel: 'Account',
      status: 'Reset requested',
      tone: Tone.NEUTRAL,
      paragraphs: [
        `Someone asked to reset the password for this account. If it was you, choose a new password with the button below. The link works once and stops working after ${details.minutes} minutes.`,
        'If you didn’t ask for this, ignore this email. Your password stays the same.',
      ],
      nextSteps: [],
      button: {
        label: 'Choose a new password',
        path:
          `${RESET_PASSWORD_PATH}?token=${encodeURIComponent(details.token)}` +
          (details.isStaff ? '&from=staff' : ''),
      },
      footer:
        'You’re getting this email because a password reset was requested on TalentFlow.',
      signOff: ['TalentFlow'],
    },
  );
}

export const VERIFY_EMAIL_PATH = '/verify-email';

export type EmailConfirmationDetails = {
  firstName: string;
  email: string;
  token: string;
  days: number;
  appUrl?: string;
};

/** "Confirm your email", sent when an applicant creates an account. */
export function emailConfirmationEmail(
  details: EmailConfirmationDetails,
): EmailContent {
  return render(
    {
      fullName: details.firstName,
      postingTitle: details.email,
      appUrl: details.appUrl,
    },
    {
      subject: 'Confirm your email for TalentFlow',
      preview: 'One click and you can start applying.',
      heading: 'Confirm your email',
      boxLabel: 'Account',
      status: 'Waiting for you',
      tone: Tone.NEUTRAL,
      paragraphs: [
        `Thanks for creating a TalentFlow account. Confirm this is your email so we know updates about your applications reach you. The link works for ${details.days} days.`,
        'If you didn’t create this account, ignore this email and nothing will happen.',
      ],
      nextSteps: [],
      button: {
        label: 'Confirm my email',
        path: `${VERIFY_EMAIL_PATH}?token=${encodeURIComponent(details.token)}`,
      },
      footer:
        'You’re getting this email because someone created a TalentFlow account with it.',
      signOff: ['TalentFlow'],
    },
  );
}

export const FORGOT_PASSWORD_PATH = '/forgot-password';

export type AccountExistsDetails = {
  firstName: string;
  email: string;
  appUrl?: string;
};

/**
 * Sent when someone signs up with an email that already has an account.
 * Sign-up answers the same either way, so only the owner learns of it.
 */
export function accountExistsEmail(
  details: AccountExistsDetails,
): EmailContent {
  return render(
    {
      fullName: details.firstName,
      postingTitle: details.email,
      appUrl: details.appUrl,
    },
    {
      subject: 'You already have a TalentFlow account',
      preview: 'Someone tried to sign up with this email.',
      heading: 'You already have an account',
      boxLabel: 'Account',
      status: 'Sign-up not needed',
      tone: Tone.NEUTRAL,
      paragraphs: [
        'Someone tried to create a TalentFlow account with this email, but it already has one. If it was you, sign in instead. If you forgot your password, you can choose a new one with the button below.',
        'If it wasn’t you, ignore this email. Nothing about your account changed.',
      ],
      nextSteps: [],
      button: { label: 'Reset my password', path: FORGOT_PASSWORD_PATH },
      footer:
        'You’re getting this email because someone tried to sign up on TalentFlow with it.',
      signOff: ['TalentFlow'],
    },
  );
}
