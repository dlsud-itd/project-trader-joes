import { buildMimeMessage, toRaw } from './gmail-message.js';

const message = {
  from: { name: 'TalentFlow', email: 'talentflow.team@gmail.com' },
  to: 'juan@example.com',
  subject: 'Application received: QA Analyst',
  html: '<p>Hi Juan</p>',
  text: 'Hi Juan',
};

/** The decoded body of the part with this content type. */
function partBody(mime: string, type: string): string {
  const start = mime.indexOf(`Content-Type: ${type}`);
  const afterHeaders = mime.indexOf('\r\n\r\n', start) + 4;
  const end = mime.indexOf('\r\n--', afterHeaders);
  return Buffer.from(
    mime.slice(afterHeaders, end).replace(/\r\n/g, ''),
    'base64',
  ).toString('utf8');
}

describe('buildMimeMessage', () => {
  it('writes the headers and both the text and HTML versions', () => {
    const mime = buildMimeMessage(message);
    expect(mime).toContain('From: "TalentFlow" <talentflow.team@gmail.com>');
    expect(mime).toContain('To: juan@example.com');
    expect(mime).toContain('Subject: Application received: QA Analyst');
    expect(mime).toContain('MIME-Version: 1.0');
    expect(mime).toContain('multipart/alternative');
    expect(partBody(mime, 'text/plain')).toBe('Hi Juan');
    expect(partBody(mime, 'text/html')).toBe('<p>Hi Juan</p>');
    expect(mime).not.toContain('Reply-To');
  });

  it('encodes a subject with accents or symbols', () => {
    const mime = buildMimeMessage({
      ...message,
      subject: 'Offer: Analyst – Dasmariñas',
    });
    const encoded = Buffer.from('Offer: Analyst – Dasmariñas').toString(
      'base64',
    );
    expect(mime).toContain(`Subject: =?UTF-8?B?${encoded}?=`);
  });

  it('keeps line breaks in a header from starting a new header', () => {
    const mime = buildMimeMessage({
      ...message,
      subject: 'Hello\r\nBcc: someone@example.com',
    });
    expect(mime).not.toMatch(/^Bcc:/m);
    expect(mime).toContain('Subject: Hello Bcc: someone@example.com');
  });

  it('sets the reply-to address when given', () => {
    const mime = buildMimeMessage({
      ...message,
      replyTo: { name: 'Juan', email: 'juan@example.com' },
    });
    expect(mime).toContain('Reply-To: "Juan" <juan@example.com>');
  });

  it('attaches a calendar invite as a calendar file', () => {
    const mime = buildMimeMessage({
      ...message,
      attachments: [{ name: 'interview.ics', content: 'BEGIN:VCALENDAR' }],
    });
    expect(mime).toContain('multipart/mixed');
    expect(mime).toContain(
      'Content-Disposition: attachment; filename="interview.ics"',
    );
    expect(partBody(mime, 'text/calendar')).toBe('BEGIN:VCALENDAR');
  });

  it('keeps base64 lines short', () => {
    const mime = buildMimeMessage({ ...message, html: 'x'.repeat(500) });
    for (const line of mime.split('\r\n')) {
      expect(line.length).toBeLessThanOrEqual(998);
    }
    expect(partBody(mime, 'text/html')).toBe('x'.repeat(500));
  });
});

describe('toRaw', () => {
  it('is URL-safe base64 without padding', () => {
    const raw = toRaw('Subject: ??>>\r\n\r\nhi');
    expect(raw).not.toMatch(/[+/=]/);
    expect(Buffer.from(raw, 'base64url').toString()).toBe(
      'Subject: ??>>\r\n\r\nhi',
    );
  });
});
