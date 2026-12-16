import { loginSchema, registerSchema } from './auth.schemas.js';

describe('auth schemas', () => {
  it('normalizes email and trims name on register', () => {
    const result = registerSchema.parse({
      name: '  Ada Lovelace  ',
      email: '  ADA@Example.COM ',
      password: 'password123',
    });
    expect(result).toEqual({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'password123',
    });
  });

  it('rejects invalid email and short password on register', () => {
    const invalidEmail = registerSchema.safeParse({
      name: 'Ada',
      email: 'not-an-email',
      password: 'password123',
    });
    expect(invalidEmail.success).toBe(false);

    const shortPassword = registerSchema.safeParse({
      name: 'Ada',
      email: 'ada@example.com',
      password: 'short',
    });
    expect(shortPassword.success).toBe(false);
  });

  it('requires a password but not the registration minimum on login', () => {
    const result = loginSchema.parse({ email: 'User@Example.com', password: 'x' });
    expect(result.email).toBe('user@example.com');
    expect(loginSchema.safeParse({ email: 'user@example.com', password: '' }).success).toBe(false);
  });
});
