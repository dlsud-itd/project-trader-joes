import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LoginDto } from './login.dto.js';

async function fields(body: object) {
  const errors = await validate(plainToInstance(LoginDto, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.map((e) => e.property).sort();
}

describe('LoginDto', () => {
  it('accepts an email and password', async () => {
    expect(
      await fields({
        email: 'manager@talentflow.dev',
        password: 'Manager123!',
      }),
    ).toEqual([]);
  });

  it('turns away oversized input before it reaches the database', async () => {
    expect(
      await fields({
        email: `${'a'.repeat(250)}@example.com`,
        password: 'x'.repeat(257),
      }),
    ).toEqual(['email', 'password']);
  });

  it('refuses extra fields such as a role', async () => {
    expect(
      await fields({
        email: 'manager@talentflow.dev',
        password: 'Manager123!',
        role: 'manager',
      }),
    ).toEqual(['role']);
  });
});
