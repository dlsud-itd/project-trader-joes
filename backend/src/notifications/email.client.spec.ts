import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_EMAIL_FROM,
  EmailClient,
  EmailError,
  parseSender,
} from './email.client.js';

const content = {
  subject: 'Application received: QA Analyst',
  html: '<p>Hi</p>',
  text: 'Hi',
};

const clientWith = (env: Record<string, string>) =>
  new EmailClient(new ConfigService(env));

describe('EmailClient', () => {
  let fetchMock: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => vi.restoreAllMocks());

  it('sends nothing when no API key is set', async () => {
    const isSent = await clientWith({}).send('juan@example.com', content);
    expect(isSent).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts the email to Resend with the key', async () => {
    fetchMock.mockResolvedValue(new Response('{"id":"1"}', { status: 200 }));

    const isSent = await clientWith({ RESEND_API_KEY: 'test-key' }).send(
      'juan@example.com',
      content,
    );

    expect(isSent).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer test-key' });
    expect(JSON.parse(init.body as string)).toEqual({
      from: DEFAULT_EMAIL_FROM,
      to: ['juan@example.com'],
      ...content,
    });
  });

  it('uses EMAIL_FROM when it is set', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    const from = 'TalentFlow <jobs@talentflow.dev>';

    await clientWith({ RESEND_API_KEY: 'k', EMAIL_FROM: from }).send(
      'juan@example.com',
      content,
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string).from).toBe(from);
  });

  it('throws when Resend refuses the email', async () => {
    fetchMock.mockResolvedValue(
      new Response('{"message":"Invalid API key"}', { status: 403 }),
    );
    const sending = clientWith({ RESEND_API_KEY: 'bad' }).send(
      'juan@example.com',
      content,
    );
    await expect(sending).rejects.toThrow(EmailError);
    await expect(sending).rejects.toThrow(/403/);
  });

  it('throws when Resend cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(
      clientWith({ RESEND_API_KEY: 'k' }).send('juan@example.com', content),
    ).rejects.toThrow(EmailError);
  });

  describe('with Gmail', () => {
    const tokenUrl = 'https://oauth2.googleapis.com/token';
    const sendUrl =
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
    const gmail = {
      GMAIL_CLIENT_ID: 'client-id',
      GMAIL_CLIENT_SECRET: 'client-secret',
      GMAIL_REFRESH_TOKEN: 'refresh-token',
      EMAIL_FROM: 'TalentFlow <talentflow.team@gmail.com>',
    };
    const tokenReply = () =>
      new Response('{"access_token":"access-1","expires_in":3599}', {
        status: 200,
      });

    it('gets an access token, then sends the email as raw MIME', async () => {
      fetchMock
        .mockResolvedValueOnce(tokenReply())
        .mockResolvedValueOnce(new Response('{"id":"m1"}', { status: 200 }));

      const isSent = await clientWith(gmail).send('juan@example.com', content);

      expect(isSent).toBe(true);
      const [url1, init1] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url1).toBe(tokenUrl);
      const form = new URLSearchParams(init1.body as string);
      expect(form.get('grant_type')).toBe('refresh_token');
      expect(form.get('refresh_token')).toBe('refresh-token');
      expect(form.get('client_id')).toBe('client-id');

      const [url2, init2] = fetchMock.mock.calls[1] as [string, RequestInit];
      expect(url2).toBe(sendUrl);
      expect(init2.headers).toMatchObject({
        Authorization: 'Bearer access-1',
      });
      const mime = Buffer.from(
        JSON.parse(init2.body as string).raw,
        'base64url',
      ).toString('utf8');
      expect(mime).toContain('From: "TalentFlow" <talentflow.team@gmail.com>');
      expect(mime).toContain('To: juan@example.com');
      expect(mime).toContain(`Subject: ${content.subject}`);
    });

    it('reuses the access token for the next email', async () => {
      fetchMock
        .mockResolvedValueOnce(tokenReply())
        .mockResolvedValue(new Response('{}', { status: 200 }));
      const client = clientWith(gmail);

      await client.send('juan@example.com', content);
      await client.send('maria@example.com', content);

      const urls = fetchMock.mock.calls.map((c: unknown[]) => c[0]);
      expect(urls).toEqual([tokenUrl, sendUrl, sendUrl]);
    });

    it('is used before Brevo and Resend', async () => {
      fetchMock
        .mockResolvedValueOnce(tokenReply())
        .mockResolvedValueOnce(new Response('{}', { status: 200 }));

      await clientWith({
        ...gmail,
        BREVO_API_KEY: 'brevo-key',
        RESEND_API_KEY: 'resend-key',
      }).send('juan@example.com', content);

      const urls = fetchMock.mock.calls.map((c: unknown[]) => c[0]);
      expect(urls).toEqual([tokenUrl, sendUrl]);
    });

    it('is skipped unless all three Gmail settings are set', async () => {
      fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));
      await clientWith({
        GMAIL_CLIENT_ID: 'client-id',
        BREVO_API_KEY: 'brevo-key',
        EMAIL_FROM: gmail.EMAIL_FROM,
      }).send('juan@example.com', content);
      expect(fetchMock.mock.calls[0][0]).toBe(
        'https://api.brevo.com/v3/smtp/email',
      );
    });

    it('throws without calling Google when EMAIL_FROM is not set', async () => {
      const { EMAIL_FROM: _unused, ...noSender } = gmail;
      const sending = clientWith(noSender).send('juan@example.com', content);
      await expect(sending).rejects.toThrow(/EMAIL_FROM/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('throws when the refresh token no longer works', async () => {
      fetchMock.mockResolvedValue(
        new Response('{"error":"invalid_grant"}', { status: 400 }),
      );
      const sending = clientWith(gmail).send('juan@example.com', content);
      await expect(sending).rejects.toThrow(EmailError);
      await expect(sending).rejects.toThrow(
        /Gmail returned 400.*invalid_grant/,
      );
    });

    it('throws when Gmail refuses the email', async () => {
      fetchMock
        .mockResolvedValueOnce(tokenReply())
        .mockResolvedValueOnce(
          new Response('{"error":{"code":403}}', { status: 403 }),
        );
      await expect(
        clientWith(gmail).send('juan@example.com', content),
      ).rejects.toThrow(/Gmail returned 403/);
    });
  });

  describe('with Brevo', () => {
    const brevoUrl = 'https://api.brevo.com/v3/smtp/email';
    const from = 'TalentFlow <talentflow.team@gmail.com>';

    it('posts the email to Brevo with the key and sender', async () => {
      fetchMock.mockResolvedValue(
        new Response('{"messageId":"1"}', { status: 201 }),
      );

      const isSent = await clientWith({
        BREVO_API_KEY: 'brevo-key',
        EMAIL_FROM: from,
      }).send('juan@example.com', content);

      expect(isSent).toBe(true);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(brevoUrl);
      expect(init.headers).toMatchObject({ 'api-key': 'brevo-key' });
      expect(JSON.parse(init.body as string)).toEqual({
        sender: { name: 'TalentFlow', email: 'talentflow.team@gmail.com' },
        to: [{ email: 'juan@example.com' }],
        subject: content.subject,
        htmlContent: content.html,
        textContent: content.text,
      });
    });

    it('sets the reply-to address when asked', async () => {
      fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));
      await clientWith({ BREVO_API_KEY: 'brevo-key', EMAIL_FROM: from }).send(
        'team@example.com',
        content,
        { replyTo: { name: 'Juan', email: 'juan@example.com' } },
      );
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(JSON.parse(init.body as string).replyTo).toEqual({
        name: 'Juan',
        email: 'juan@example.com',
      });
    });

    it('is used instead of Resend when both keys are set', async () => {
      fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));

      await clientWith({
        BREVO_API_KEY: 'brevo-key',
        RESEND_API_KEY: 'resend-key',
        EMAIL_FROM: from,
      }).send('juan@example.com', content);

      expect(fetchMock).toHaveBeenCalledOnce();
      const [url] = fetchMock.mock.calls[0] as [string];
      expect(url).toBe(brevoUrl);
    });

    it('throws without calling Brevo when EMAIL_FROM is not set', async () => {
      const sending = clientWith({ BREVO_API_KEY: 'brevo-key' }).send(
        'juan@example.com',
        content,
      );
      await expect(sending).rejects.toThrow(EmailError);
      await expect(sending).rejects.toThrow(/EMAIL_FROM/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('throws when Brevo refuses the email', async () => {
      fetchMock.mockResolvedValue(
        new Response('{"code":"unauthorized"}', { status: 401 }),
      );
      const sending = clientWith({
        BREVO_API_KEY: 'bad',
        EMAIL_FROM: from,
      }).send('juan@example.com', content);
      await expect(sending).rejects.toThrow(EmailError);
      await expect(sending).rejects.toThrow(/Brevo returned 401/);
    });

    it('throws when Brevo cannot be reached', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));
      await expect(
        clientWith({ BREVO_API_KEY: 'k', EMAIL_FROM: from }).send(
          'juan@example.com',
          content,
        ),
      ).rejects.toThrow(EmailError);
    });
  });
});

describe('parseSender', () => {
  it('splits a name and address', () => {
    expect(parseSender('TalentFlow <jobs@gmail.com>')).toEqual({
      name: 'TalentFlow',
      email: 'jobs@gmail.com',
    });
  });

  it('strips quotes around the name', () => {
    expect(parseSender('"TalentFlow Jobs" <jobs@gmail.com>')).toEqual({
      name: 'TalentFlow Jobs',
      email: 'jobs@gmail.com',
    });
  });

  it('accepts a bare address', () => {
    expect(parseSender(' jobs@gmail.com ')).toEqual({
      email: 'jobs@gmail.com',
    });
    expect(parseSender('<jobs@gmail.com>')).toEqual({
      email: 'jobs@gmail.com',
    });
  });
});
