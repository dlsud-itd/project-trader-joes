import { randomUUID } from 'node:crypto';

/** Gmail wants each base64 line at most this long (RFC 2045). */
const BASE64_LINE = 76;
const CRLF = '\r\n';

/** One email, ready to be written out as a raw message for the Gmail API. */
export type GmailMessage = {
  from: { name?: string; email: string };
  to: string;
  replyTo?: { name?: string; email: string };
  subject: string;
  html: string;
  text: string;
  attachments?: { name: string; content: string }[];
};

/** Line breaks in a header would let text start a new header. */
const oneLine = (value: string): string => value.replace(/[\r\n]+/g, ' ');

/** Plain ASCII as is; anything else as a UTF-8 "encoded word" (RFC 2047). */
function headerText(value: string): string {
  const clean = oneLine(value);
  return /^[\x20-\x7e]*$/.test(clean)
    ? clean
    : `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

/** `"Name" <address>`, or just the address. */
function address({ name, email }: { name?: string; email: string }): string {
  const cleanEmail = oneLine(email).trim();
  if (!name) return cleanEmail;
  const encoded = headerText(name);
  const shown =
    encoded === oneLine(name) ? `"${encoded.replace(/["\\]/g, '')}"` : encoded;
  return `${shown} <${cleanEmail}>`;
}

/** Base64 of the text, split into lines for a MIME body. */
function base64Lines(text: string): string {
  const encoded = Buffer.from(text, 'utf8').toString('base64');
  return (
    encoded.match(new RegExp(`.{1,${BASE64_LINE}}`, 'g'))?.join(CRLF) ?? ''
  );
}

/** A calendar invite opens in calendar apps; anything else is a plain file. */
function attachmentType(name: string): string {
  return name.toLowerCase().endsWith('.ics')
    ? 'text/calendar; charset=UTF-8'
    : 'application/octet-stream';
}

function part(headers: string[], body: string): string {
  return [...headers, '', body].join(CRLF);
}

function multipart(type: string, boundary: string, parts: string[]): string {
  return [
    `Content-Type: multipart/${type}; boundary="${boundary}"`,
    '',
    ...parts.map((p) => `--${boundary}${CRLF}${p}`),
    `--${boundary}--`,
  ].join(CRLF);
}

/**
 * The whole email as one MIME message: the plain text and HTML versions,
 * plus any attachments.
 */
export function buildMimeMessage(message: GmailMessage): string {
  const textPart = part(
    [
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
    ],
    base64Lines(message.text),
  );
  const htmlPart = part(
    [
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
    ],
    base64Lines(message.html),
  );
  let body = multipart('alternative', `alt-${randomUUID()}`, [
    textPart,
    htmlPart,
  ]);

  if (message.attachments?.length) {
    const files = message.attachments.map((file) => {
      const name = oneLine(file.name).replace(/"/g, '');
      return part(
        [
          `Content-Type: ${attachmentType(name)}; name="${name}"`,
          'Content-Transfer-Encoding: base64',
          `Content-Disposition: attachment; filename="${name}"`,
        ],
        base64Lines(file.content),
      );
    });
    body = multipart('mixed', `mix-${randomUUID()}`, [body, ...files]);
  }

  const headers = [
    `From: ${address(message.from)}`,
    `To: ${oneLine(message.to).trim()}`,
    ...(message.replyTo ? [`Reply-To: ${address(message.replyTo)}`] : []),
    `Subject: ${headerText(message.subject)}`,
    'MIME-Version: 1.0',
  ];
  return [...headers, body].join(CRLF);
}

/** What the Gmail API wants in `raw`: base64url, no padding. */
export function toRaw(mime: string): string {
  return Buffer.from(mime, 'utf8').toString('base64url');
}
