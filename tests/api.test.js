import { describe, test, beforeEach } from 'node:test';
import { expect } from './assertions.js';
import request from 'supertest';
import { createApp, chargeSummary } from '../server/app.js';
import { LocalStore } from '../server/store.js';
import { DEMO_LANDLORD } from '../server/seed.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('CS-10 API and authorization', () => {
  let app, student, landlord, store;
  beforeEach(async () => {
    store = new LocalStore();
    app = createApp({allowDemoLogin:true, store });
    student = request.agent(app); landlord = request.agent(app);
    await student.post('/api/auth/demo').send({ role: 'student' }).expect(200);
    await landlord.post('/api/auth/demo').send({ role: 'landlord' }).expect(200);
  });
  test('lists and filters public homes; blocks unauthenticated private data', async () => {
    const all = await request(app).get('/api/listings').expect(200);
    expect(all.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(all.body).toHaveLength(6);
    const found = await request(app).get('/api/listings?q=Willow&max=4000&available=true').expect(200);
    expect(found.body).toHaveLength(1);
    expect(found.body[0].title).toBe('The Willow House');
    await request(app).get('/api/rent').expect(401);
    await request(app).get('/api/inquiries').expect(401);
    await request(app).get('/api/listings?max=bad').expect(400);
    await request(app).get('/api/no-such-route').expect(404);
  });
  test('student cannot edit listings or write rent records', async () => {
    const home = store.data.listings[0];
    await student.put('/api/listings/' + home.id).send(home).expect(403);
    await student.post('/api/leases').send({}).expect(403);
    await student.post('/api/payments').send({}).expect(403);
    const other = request.agent(app);
    await other.post('/api/auth/demo').send({ role: 'landlord' });
    store.data.listings[0].owner_id = '44444444-4444-4444-8444-444444444444';
    await other.put('/api/listings/' + home.id).send(home).expect(403);
  });
  test('landlord can add, update, delete an unlinked home, with validation', async () => {
    const { id, owner_id, created_at, ...data } = store.data.listings[0];
    await landlord.post('/api/listings').send({ ...data, title: '', available: 999 }).expect(400);
    const created = await landlord.post('/api/listings').send({ ...data, title: 'Test house' }).expect(201);
    expect(created.body.owner_id).toBe(DEMO_LANDLORD);
    await landlord.put('/api/listings/' + created.body.id).send({ ...data, title: 'Updated house' }).expect(200);
    await landlord.delete('/api/listings/' + created.body.id).expect(200);
    await landlord.delete('/api/listings/' + id).expect(409);
  });
  test('favorites belong to each user and toggle safely', async () => {
    const listing_id = store.data.listings[0].id;
    await student.post('/api/favorites').send({ listing_id }).expect(200);
    expect((await student.get('/api/favorites')).body).toHaveLength(1);
    expect((await landlord.get('/api/favorites')).body).toHaveLength(0);
    await student.post('/api/favorites').send({ listing_id }).expect(200);
    expect((await student.get('/api/favorites')).body).toHaveLength(0);
  });
  test('inquiries persist and receive landlord replies; full homes reject new inquiries', async () => {
    const created = await student.post('/api/inquiries').send({ listing_id: store.data.listings[0].id, message: 'May I book a viewing?' }).expect(201);
    await landlord.put('/api/inquiries/' + created.body.id).send({ reply: 'Yes, Saturday is available.' }).expect(200);
    const inbox = await student.get('/api/inquiries').expect(200);
    expect(inbox.body.find(i => i.id === created.body.id).status).toBe('Replied');
    await student.put('/api/inquiries/' + created.body.id).send({ reply: 'Spoof' }).expect(403);
    await student.post('/api/inquiries').send({ listing_id: store.data.listings[5].id, message: 'Hello' }).expect(409);
  });
  test('rent visibility is restricted to the student’s own tenancy', async () => {
    const s = (await student.get('/api/rent').expect(200)).body;
    const l = (await landlord.get('/api/rent').expect(200)).body;
    expect(s.leases).toHaveLength(1); expect(l.leases).toHaveLength(2);
    expect(s.charges).toHaveLength(2); expect(s.payments).toHaveLength(1);
  });
  test('validates tenancy dates, accounts, overlap, charge months and duplicate charges', async () => {
    const lease = store.data.leases[0];
    const payload = { listing_id: store.data.listings[2].id, tenant_name: 'Alex Reyes', tenant_email: 'alex@demo.local', room: 'Studio 1', monthly_rent: 5200, due_day: 6, start_date: '2026-10-01', end_date: '2027-05-31' };
    await landlord.post('/api/leases').send({ ...payload, start_date: '2026-02-30' }).expect(400);
    await landlord.post('/api/leases').send({ ...payload, tenant_email: 'missing@demo.local' }).expect(400);
    const added = await landlord.post('/api/leases').send(payload).expect(201);
    await landlord.post('/api/leases').send(payload).expect(409);
    await landlord.post('/api/charges').send({ lease_id: added.body.id, month: '2026-11' }).expect(201);
    await landlord.post('/api/charges').send({ lease_id: added.body.id, month: '2026-11' }).expect(409);
    await landlord.post('/api/charges').send({ lease_id: added.body.id, month: '2028-01' }).expect(400);
    expect(lease.due_day).toBe(5);
  });
  test('requires full payments, rejects partial amounts, duplicates and future dates', async () => {
    const charge = store.data.charges.find(c => c.month === new Date().toISOString().slice(0, 7));
    const data = { charge_id: charge.id, amount: 1000, paid_on: '2026-10-01', method: 'Cash', reference: 'RECEIPT-1' };
    await landlord.post('/api/payments').send(data).expect(400);
    data.amount=charge.amount;
    await landlord.post('/api/payments').send(data).expect(201);
    await landlord.post('/api/payments').send(data).expect(409);
    await landlord.post('/api/payments').send({ ...data, amount: charge.amount, reference: 'OVER' }).expect(400);
    await landlord.post('/api/payments').send({ ...data, reference: 'FUTURE', paid_on: '2099-01-01' }).expect(400);
    const summary = (await landlord.get('/api/rent')).body.charges.find(c => c.id === charge.id);
    expect(summary.paid).toBe(charge.amount); expect(summary.balance).toBe(0);
  });
  test('simultaneous local payments cannot overpay a charge', async () => {
    const charge = store.data.charges.find(c => !store.data.payments.some(p => p.charge_id === c.id));
    const payload = { charge_id: charge.id, amount: charge.amount, paid_on: '2026-10-01', method: 'Cash' };
    const responses = await Promise.all(['RACE-A', 'RACE-B'].map(reference => landlord.post('/api/payments').send({ ...payload, reference })));
    expect(responses.map(r => r.status).sort()).toEqual([201, 400]);
  });
  test('malformed JSON produces a JSON error and sessions log out', async () => {
    const bad = await student.post('/api/inquiries').set('Content-Type', 'application/json').send('{oops').expect(400);
    expect(bad.body.message).toBeTruthy();
    await student.post('/api/auth/logout').expect(200);
    await student.get('/api/rent').expect(401);
  });
});
test('money and overdue boundary calculations', () => {
  const charge = { id: 'x', amount: 3000, due_date: '2026-11-27' };
  expect(chargeSummary(charge, [], '2026-11-27').status).toBe('Upcoming');
  expect(chargeSummary(charge, [], '2026-11-28').status).toBe('Overdue');
  expect(chargeSummary(charge, [{ charge_id: 'x', amount: 3000 }], '2026-11-28').status).toBe('Paid');
});
test('local records survive a new store instance', async () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'haya-test-')), 'demo.json');
  const first = new LocalStore(file);
  await first.insert('favorites', { user_id: 'test', listing_id: 'example' });
  const second = new LocalStore(file);
  expect((await second.all('favorites'))[0].user_id).toBe('test');
});
