import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

const app = createApp();

describe('Auth & Session Rotation API', () => {
  it('registers user, seeds default account & categories, rotates refresh token, and detects token reuse', async () => {
    const agent = request.agent(app);

    const regRes = await agent.post('/api/v1/auth/register').send({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'Password123!',
      currency: 'USD',
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.success).toBe(true);
    expect(regRes.body.data.user.email).toBe('ada@example.com');
    expect(regRes.body.data.accessToken).toBeTruthy();

    const initialCookie = regRes.headers['set-cookie']?.[0];
    expect(initialCookie).toContain('financy_refresh_token=');

    const token = regRes.body.data.accessToken;

    const accountsRes = await request(app)
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`);
    expect(accountsRes.status).toBe(200);
    expect(accountsRes.body.data.accounts).toHaveLength(1);
    expect(accountsRes.body.data.accounts[0].name).toBe('Main Checking');

    const catsRes = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', `Bearer ${token}`);
    expect(catsRes.status).toBe(200);
    expect(catsRes.body.data.categories.length).toBeGreaterThanOrEqual(10);

    // First refresh rotates token cleanly
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', initialCookie);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeTruthy();
    const rotatedCookie = refreshRes.headers['set-cookie']?.[0];
    expect(rotatedCookie).toBeTruthy();
    expect(rotatedCookie).not.toBe(initialCookie);

    // Reusing already-rotated token triggers family revocation
    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', initialCookie);
    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.error.code).toBe('SESSION_COMPROMISED');

    // Rotated cookie from same family is now also revoked
    const afterCompromiseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', rotatedCookie);
    expect(afterCompromiseRes.status).toBe(401);
  });

  it('rejects duplicate email registration and invalid payloads cleanly', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Grace Hopper',
      email: 'grace@example.com',
      password: 'Password123!',
    });

    const dupRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Grace 2',
      email: 'grace@example.com',
      password: 'Password123!',
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('EMAIL_IN_USE');

    const badRes = await request(app).post('/api/v1/auth/login').send({
      email: 'not-an-email',
      password: '',
      extraInjectedField: { $gt: '' },
    });
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
  });
});

