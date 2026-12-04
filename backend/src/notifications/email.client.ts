import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EmailContent } from './email-templates.js';
import { buildMimeMessage, toRaw } from './gmail-message.js';

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const RESEND_URL = 'https://api.resend.com/emails';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GMAIL_SEND_URL =
  'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
/** Get a new Gmail access token this long before the old one runs out. */
const TOKEN_MARGIN_MS = 60_000;
const TIMEOUT_MS = 10_000;
/** How much of the provider's error reply to keep in the log. */
const MAX_ERROR_DETAIL_CHARS = 300;
/** `Name <address>`: captures the name and the address. */
const NAMED_SENDER = /^\s*(.*?)\s*<\s*([^<>\s]+)\s*>\s*$/;
/** A name wrapped in double quotes: captures the name inside them. */
const QUOTED_NAME = /^"(.*)"$/;

/**
 * Used with Resend when EMAIL_FROM is not set. Resend's test sender works
 * without a verified domain, but then only delivers to the Resend account's
 * own email. Brevo has no test sender, so it always needs EMAIL_FROM.
 */
export const DEFAULT_EMAIL_FROM = 'TalentFlow <onboarding@resend.dev>';

/** The services that can send applicant emails. */
export enum EmailProvider {
  GMAIL = 'Gmail',
  BREVO = 'Brevo',
  RESEND = 'Resend',
}

/** Who an email is from, in the shape Brevo expects. */
export type EmailSender = {
  name?: string;
  email: string;
};

/** What to send to an email provider's API, besides the URL. */
type ProviderRequest = {
  headers: Record<string, string>;
  body: unknown;
  /** Send the body as a web form instead of JSON (Google's token URL). */
  isForm?: boolean;
};

/** What Google's token URL sends back. */
type GoogleToken = { access_token: string; expires_in: number };

/** Extra options for one email. */
export type SendOptions = {
  /** Where replies go, e.g. the applicant who wrote to the team. */
  replyTo?: EmailSender;
  /** Files to attach, e.g. an "Add to calendar" invite. */
  attachments?: EmailAttachment[];
};

/** A small file sent with the email. */
export type EmailAttachment = {
  name: string;
  /** The file's text; sent base64-encoded. */
  content: string;
};

const base64 = (text: string): string =>
  Buffer.from(text, 'utf8').toString('base64');

/** Thrown when the email provider can't be reached or refuses the email. */
export class EmailError extends Error {}

/** Reads `TalentFlow <jobs@gmail.com>` or just `jobs@gmail.com`. */
export function parseSender(from: string): EmailSender {
  const match = NAMED_SENDER.exec(from);
  if (!match) return { email: from.trim() };
  const [, rawName, email] = match;
  const name = rawName.replace(QUOTED_NAME, '$1').trim();
  return name ? { name, email } : { email };
}

/**
 * Sends email through Gmail, Brevo (https://brevo.com) or Resend
 * (https://resend.com), all free.
 *
 * - GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REFRESH_TOKEN set: sends
 *   as that Gmail account through the Gmail API. It uses HTTPS, so it works
 *   on hosts that block email ports (Render's free plan). Needs EMAIL_FROM
 *   set to that Gmail address. Reaches any applicant, about 500 a day.
 * - Otherwise BREVO_API_KEY set: sends through Brevo from EMAIL_FROM, which must be a
 *   sender verified in Brevo (a Gmail address works). Reaches any applicant.
 * - Otherwise RESEND_API_KEY set: sends through Resend, as a backup.
 * - Neither set: email is turned off and nothing is sent.
 */
@Injectable()
export class EmailClient {
  private readonly logger = new Logger(EmailClient.name);

  /** The current Gmail access token and when it stops working. */
  private gmailToken: { value: string; expiresAt: number } | null = null;

  constructor(private readonly config: ConfigService) {}

  /**
   * Returns false when email is turned off, true once the provider
   * accepts it.
   */
  async send(
    to: string,
    content: EmailContent,
    options: SendOptions = {},
  ): Promise<boolean> {
    const gmail = this.gmailSettings();
    if (gmail) {
      await this.sendWithGmail(gmail, to, content, options);
      return true;
    }
    const brevoKey = this.config.get<string>('BREVO_API_KEY');
    if (brevoKey) {
      await this.sendWithBrevo(brevoKey, to, content, options);
      return true;
    }
    const resendKey = this.config.get<string>('RESEND_API_KEY');
    if (resendKey) {
      await this.sendWithResend(resendKey, to, content, options);
      return true;
    }
    this.logger.debug(`Email turned off; not sent: "${content.subject}"`);
    return false;
  }

  /** The three Gmail settings, or null unless all three are set. */
  private gmailSettings() {
    const clientId = this.config.get<string>('GMAIL_CLIENT_ID');
    const clientSecret = this.config.get<string>('GMAIL_CLIENT_SECRET');
    const refreshToken = this.config.get<string>('GMAIL_REFRESH_TOKEN');
    return clientId && clientSecret && refreshToken
      ? { clientId, clientSecret, refreshToken }
      : null;
  }

  private async sendWithGmail(
    settings: NonNullable<ReturnType<EmailClient['gmailSettings']>>,
    to: string,
    { subject, html, text }: EmailContent,
    { replyTo, attachments }: SendOptions,
  ): Promise<void> {
    const from = this.config.get<string>('EMAIL_FROM');
    if (!from) {
      throw new EmailError(
        'EMAIL_FROM must be set to the Gmail address to send with Gmail.',
      );
    }
    const accessToken = await this.gmailAccessToken(settings);
    const mime = buildMimeMessage({
      from: parseSender(from),
      to,
      replyTo,
      subject,
      html,
      text,
      attachments,
    });
    await this.post(EmailProvider.GMAIL, GMAIL_SEND_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      body: { raw: toRaw(mime) },
    });
  }

  /**
   * A short-lived access token from the long-lived refresh token, kept
   * until just before it runs out. "invalid_grant" means the refresh token
   * was revoked or has expired: make a new one.
   */
  private async gmailAccessToken({
    clientId,
    clientSecret,
    refreshToken,
  }: NonNullable<ReturnType<EmailClient['gmailSettings']>>): Promise<string> {
    if (this.gmailToken && Date.now() < this.gmailToken.expiresAt) {
      return this.gmailToken.value;
    }
    const res = await this.post(EmailProvider.GMAIL, GOOGLE_TOKEN_URL, {
      headers: {},
      isForm: true,
      body: {
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      },
    });
    const token = (await res.json()) as GoogleToken;
    this.gmailToken = {
      value: token.access_token,
      expiresAt: Date.now() + token.expires_in * 1000 - TOKEN_MARGIN_MS,
    };
    return token.access_token;
  }

  private async sendWithBrevo(
    apiKey: string,
    to: string,
    { subject, html, text }: EmailContent,
    { replyTo, attachments }: SendOptions,
  ): Promise<void> {
    const from = this.config.get<string>('EMAIL_FROM');
    if (!from) {
      throw new EmailError(
        'EMAIL_FROM must be set to a Brevo-verified sender to send with Brevo.',
      );
    }
    await this.post(EmailProvider.BREVO, BREVO_URL, {
      headers: { 'api-key': apiKey, Accept: 'application/json' },
      body: {
        sender: parseSender(from),
        to: [{ email: to }],
        ...(replyTo && { replyTo }),
        ...(attachments?.length && {
          attachment: attachments.map((a: EmailAttachment) => ({
            name: a.name,
            content: base64(a.content),
          })),
        }),
        subject,
        htmlContent: html,
        textContent: text,
      },
    });
  }

  private async sendWithResend(
    apiKey: string,
    to: string,
    { subject, html, text }: EmailContent,
    { replyTo, attachments }: SendOptions,
  ): Promise<void> {
    const from = this.config.get<string>('EMAIL_FROM') || DEFAULT_EMAIL_FROM;
    await this.post(EmailProvider.RESEND, RESEND_URL, {
      headers: { Authorization: `Bearer ${apiKey}` },
      body: {
        from,
        to: [to],
        ...(replyTo && { reply_to: replyTo.email }),
        ...(attachments?.length && {
          attachments: attachments.map((a: EmailAttachment) => ({
            filename: a.name,
            content: base64(a.content),
          })),
        }),
        subject,
        html,
        text,
      },
    });
  }

  private async post(
    provider: EmailProvider,
    url: string,
    { headers, body, isForm }: ProviderRequest,
  ): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': isForm
            ? 'application/x-www-form-urlencoded'
            : 'application/json',
        },
        body: isForm
          ? new URLSearchParams(body as Record<string, string>).toString()
          : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new EmailError(`${provider} request failed: ${String(err)}`);
    }
    if (!res.ok) {
      // The body explains the error but never contains the key.
      const detail = (await res.text()).slice(0, MAX_ERROR_DETAIL_CHARS);
      throw new EmailError(`${provider} returned ${res.status}: ${detail}`);
    }
    return res;
  }
}
