import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegisterApplicantDto } from './register-applicant.dto.js';

const valid = {
  email: 'ana@example.com',
  password: 'Password123',
  first_name: 'Ana',
  last_name: 'Cruz',
  accepted_privacy: true,
};

async function check(body: object) {
  const dto = plainToInstance(RegisterApplicantDto, body);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, fields: errors.map((e) => e.property) };
}

describe('RegisterApplicantDto', () => {
  it('accepts a valid sign-up', async () => {
    expect((await check(valid)).fields).toEqual([]);
  });

  it('trims spaces around the names', async () => {
    const { dto, fields } = await check({
      ...valid,
      first_name: '  Ana ',
      last_name: ' Cruz  ',
    });
    expect(fields).toEqual([]);
    expect(dto.first_name).toBe('Ana');
    expect(dto.last_name).toBe('Cruz');
  });

  it('rejects names made of only spaces', async () => {
    const { fields } = await check({
      ...valid,
      first_name: '   ',
      last_name: ' ',
    });
    expect(fields.sort()).toEqual(['first_name', 'last_name']);
  });

  it('rejects emails longer than the 255-character column', async () => {
    const email = `${'a'.repeat(250)}@example.com`;
    expect((await check({ ...valid, email })).fields).toEqual(['email']);
  });

  it('rejects passwords over 72 characters, which bcrypt would cut off', async () => {
    const password = `Pass1${'x'.repeat(68)}`;
    expect((await check({ ...valid, password })).fields).toEqual(['password']);
    expect(
      (await check({ ...valid, password: password.slice(0, 72) })).fields,
    ).toEqual([]);
  });

  it('needs the privacy notice ticked', async () => {
    const { accepted_privacy: _a, ...unticked } = valid;
    expect((await check(unticked)).fields).toEqual(['accepted_privacy']);
  });
});
