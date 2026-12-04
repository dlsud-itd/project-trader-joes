import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateProfileDto } from './update-profile.dto.js';

async function check(body: object) {
  const dto = plainToInstance(UpdateProfileDto, body);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, fields: errors.map((e) => e.property) };
}

describe('UpdateProfileDto', () => {
  it('accepts a name and trims it', async () => {
    const { dto, fields } = await check({
      first_name: ' Ana ',
      last_name: 'Cruz ',
    });
    expect(fields).toEqual([]);
    expect(dto).toMatchObject({ first_name: 'Ana', last_name: 'Cruz' });
  });

  it('refuses blank names', async () => {
    expect((await check({ first_name: '   ', last_name: '' })).fields).toEqual([
      'first_name',
      'last_name',
    ]);
  });

  it('only changes the name: no email or role', async () => {
    const { fields } = await check({
      first_name: 'Ana',
      last_name: 'Cruz',
      role: 'manager',
      email: 'x@example.com',
    });
    expect(fields).toEqual(expect.arrayContaining(['role', 'email']));
  });
});
