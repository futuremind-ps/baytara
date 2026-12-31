import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seedDemo } from '../src/seed.js';
import { addDays, todayISO } from '../src/domain.js';

const db = openDb(':memory:');
seedDemo(db);
const server = createApp(db).listen(0);
let base = '';
before(() => { base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
after(() => server.close());

async function call(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const res = await fetch(`${base}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, any> = {};
  try { data = JSON.parse(text); } catch { /* csv etc */ }
  return { status: res.status, data, text, headers: res.headers };
}
let token = '';
let ownerId = 0; let petId = 0; let petCode = ''; let visitId = 0; let boardingId = 0; let itemId = 0;

test('health', async () => {
  const r = await call('/api/health');
  assert.equal(r.status, 200); assert.equal(r.data.app, 'baytara');
});
test('demo login + me (عيادة الرفق البيطرية / rifq)', async () => {
  const r = await call('/api/auth/login', { method: 'POST', body: { email: 'demo@baytara.app', password: 'demo1234' } });
  assert.equal(r.status, 200); token = r.data.token;
  assert.equal(r.data.clinic.slug, 'rifq');
  const me = await call('/api/me', { token });
  assert.equal(me.data.clinic.name, 'عيادة الرفق البيطرية');
});
test('login rejects wrong password; protected routes need auth', async () => {
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'demo@baytara.app', password: 'wrong-pass' } })).status, 401);
  assert.equal((await call('/api/pets')).status, 401);
  assert.equal((await call('/api/pets', { token: 'bad.token.here' })).status, 401);
});
test('dashboard reflects seed', async () => {
  const r = await call('/api/dashboard', { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.totalPets, 8);
  assert.equal(r.data.totalOwners, 7);
  assert.ok(r.data.vaccinesOverdue >= 2);
  assert.ok(r.data.boardingInHouse >= 1);
  assert.ok(r.data.lowStockCount >= 3);
});
test('pets search is arabic-normalized; species filter works', async () => {
  const r = await call(`/api/pets?q=${encodeURIComponent('احمد الخطيب')}`, { token });
  assert.equal(r.data.pets.length, 2); // لولو + ماكس
  const cats = await call('/api/pets?species=cat', { token });
  assert.equal(cats.data.pets.length, 3);
  assert.ok(cats.data.pets.every((p: any) => p.species === 'cat'));
});
test('create owner + pet (code generated, schedule attached)', async () => {
  const o = await call('/api/owners', { method: 'POST', token, body: { name: 'مالك اختبار', phone: '0599222001' } });
  assert.equal(o.status, 201); ownerId = o.data.owner.id;
  const p = await call('/api/pets', {
    method: 'POST', token,
    body: { ownerId, name: 'نجمة', species: 'cat', breed: 'سيامي', birthDate: addDays(todayISO(), -400), weightKg: 3.8, allergies: 'لا شيء' },
  });
  assert.equal(p.status, 201); petId = p.data.pet.id; petCode = p.data.pet.code;
  assert.match(petCode, /^BT-/);
  assert.ok(Array.isArray(p.data.pet.schedule));
  assert.ok(p.data.pet.vaccinesOverdue >= 1); // unvaccinated adult cat
});
test('duplicate owner phone rejected', async () => {
  const r = await call('/api/owners', { method: 'POST', token, body: { name: 'آخر', phone: '+970599222001' } });
  assert.equal(r.status, 409);
});
test('formulary + dosage calculator endpoints', async () => {
  const f = await call('/api/formulary', { token });
  assert.ok(f.data.drugs.length >= 12);
  assert.match(f.data.disclaimerAr, /غير شامل/);
  const ok = await call('/api/dosage/calculate', {
    method: 'POST', token, body: { drugKey: 'meloxicam', species: 'dog', weightKg: 10, mgPerKg: 0.2 },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.result.doseMg, 2);
  const blocked = await call('/api/dosage/calculate', {
    method: 'POST', token, body: { drugKey: 'paracetamol', species: 'cat', weightKg: 4 },
  });
  assert.equal(blocked.status, 422);
  assert.equal(blocked.data.result.reason, 'contraindicated');
});
test('visit SOAP + prescription requires vet verification, dose computed server-side', async () => {
  const v = await call('/api/visits', {
    method: 'POST', token,
    body: {
      petId, reason: 'التهاب أذن', subjective: 'يحك أذنه', objective: 'احمرار',
      assessment: 'التهاب أذن خارجي', plan: 'مضاد حيوي ومراجعة', weightKg: 3.8, feeMinor: 7000,
    },
  });
  assert.equal(v.status, 201); visitId = v.data.visit.id;
  const noAck = await call(`/api/visits/${visitId}/prescriptions`, {
    method: 'POST', token, body: { drugKey: 'amoxicillin-clavulanate', mgPerKg: 12.5 },
  });
  assert.equal(noAck.status, 400);
  const rx = await call(`/api/visits/${visitId}/prescriptions`, {
    method: 'POST', token,
    body: { drugKey: 'amoxicillin-clavulanate', mgPerKg: 12.5, durationDays: 7, priceMinor: 3000, vetVerified: true },
  });
  assert.equal(rx.status, 201);
  assert.equal(rx.data.prescription.dose_mg, 47.5); // 12.5 * 3.8
  assert.equal(rx.data.prescription.vet_verified, 1);
  const detail = await call(`/api/visits/${visitId}`, { token });
  assert.equal(detail.data.cost.totalMinor, 10000);
});
test('prescription of contraindicated drug for cat is blocked even with ack', async () => {
  const r = await call(`/api/visits/${visitId}/prescriptions`, {
    method: 'POST', token, body: { drugKey: 'carprofen', vetVerified: true },
  });
  assert.equal(r.status, 422);
});
test('record vaccination updates schedule + next due; wrong species rejected', async () => {
  const bad = await call(`/api/pets/${petId}/vaccinations`, { method: 'POST', token, body: { vaccineKey: 'dhpp' } });
  assert.equal(bad.status, 400);
  const ok = await call(`/api/pets/${petId}/vaccinations`, {
    method: 'POST', token, body: { vaccineKey: 'rabies', batch: 'TEST-1', priceMinor: 5000 },
  });
  assert.equal(ok.status, 201);
  assert.ok(ok.data.vaccination.next_due_date > todayISO());
  const rabies = ok.data.pet.schedule.find((s: any) => s.key === 'rabies');
  assert.equal(rabies.dosesGiven, 1);
});
test('deworming record pushes next due out', async () => {
  const r = await call(`/api/pets/${petId}/dewormings`, {
    method: 'POST', token, body: { product: 'أقراص اختبار' },
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.pet.deworm.status, 'upcoming');
});
test('vaccines due list + reminder log (log-only, honest note)', async () => {
  const due = await call('/api/vaccines/due', { token });
  assert.ok(due.data.vaccines.length >= 1);
  assert.ok(due.data.vaccines.some((v: any) => v.status === 'overdue'));
  const remind = await call('/api/vaccines/remind', { method: 'POST', token, body: {} });
  assert.equal(remind.status, 200);
  assert.ok(remind.data.logged >= 1);
  assert.match(remind.data.note, /لم تُرسل/);
  const notifs = await call('/api/notifications', { token });
  assert.ok(notifs.data.notifications.every((n: any) => n.channel === 'log' && n.status === 'logged'));
});
test('boarding booking prices by size and respects capacity', async () => {
  const inD = addDays(todayISO(), 10); const outD = addDays(todayISO(), 13);
  const r = await call('/api/boarding', { method: 'POST', token, body: { petId, checkIn: inD, checkOut: outD } });
  assert.equal(r.status, 201); boardingId = r.data.boarding.id;
  assert.equal(r.data.boarding.nights, 3);
  assert.equal(r.data.boarding.size, 'small'); // 3.8kg cat
  assert.equal(r.data.boarding.total_minor, 3 * 4000);
  const bad = await call('/api/boarding', { method: 'POST', token, body: { petId, checkIn: outD, checkOut: inD } });
  assert.equal(bad.status, 400);
});
test('boarding capacity: shrinking capacity to in-house count blocks new overlap', async () => {
  const clinic = await call('/api/clinic', { token });
  const patch = await call('/api/clinic', {
    method: 'PATCH', token, body: { ...clinic.data.clinic, boardingCapacity: 1 },
  });
  assert.equal(patch.status, 200);
  // ماكس is checked in today..+3; another overlapping booking must fail.
  const pets = await call('/api/pets', { token });
  const lulu = pets.data.pets.find((p: any) => p.code === 'BT-DEMO01');
  const clash = await call('/api/boarding', {
    method: 'POST', token,
    body: { petId: lulu.id, checkIn: todayISO(), checkOut: addDays(todayISO(), 2) },
  });
  assert.equal(clash.status, 409);
  // restore
  await call('/api/clinic', { method: 'PATCH', token, body: { ...clinic.data.clinic, boardingCapacity: 8 } });
});
test('boarding status transitions + cancel', async () => {
  const r = await call(`/api/boarding/${boardingId}`, { method: 'PATCH', token, body: { status: 'checked_in' } });
  assert.equal(r.data.boarding.status, 'checked_in');
  const cancel = await call(`/api/boarding/${boardingId}`, { method: 'DELETE', token });
  assert.equal(cancel.status, 200);
  const list = await call('/api/boarding', { token });
  assert.equal(list.data.boarding.find((b: any) => b.id === boardingId).status, 'cancelled');
});
test('inventory CRUD + adjust + low-stock alert', async () => {
  const c = await call('/api/inventory', {
    method: 'POST', token,
    body: { name: 'صنف اختبار', category: 'med', unit: 'حبة', stockQty: 10, reorderLevel: 5, priceMinor: 100 },
  });
  assert.equal(c.status, 201); itemId = c.data.item.id;
  assert.equal(c.data.item.stockStatus, 'ok');
  const adj = await call(`/api/inventory/${itemId}/adjust`, { method: 'POST', token, body: { delta: -7 } });
  assert.equal(adj.data.item.stock_qty, 3);
  assert.equal(adj.data.item.stockStatus, 'low');
  const over = await call(`/api/inventory/${itemId}/adjust`, { method: 'POST', token, body: { delta: -99 } });
  assert.equal(over.status, 400);
  const low = await call('/api/inventory?filter=low', { token });
  assert.ok(low.data.items.some((i: any) => i.id === itemId));
});
test('vaccine card QR + portal login (phone + pet code)', async () => {
  const pets = await call('/api/pets', { token });
  const lulu = pets.data.pets.find((p: any) => p.code === 'BT-DEMO01');
  const card = await call(`/api/pets/${lulu.id}/vaccine-card`, { token });
  assert.equal(card.status, 200);
  assert.ok(String(card.data.qr).startsWith('data:image/png'));
  assert.equal(card.data.portalPath, '/owner/rifq');
  const portal = await call('/api/portal/rifq/login', {
    method: 'POST', body: { phone: '0599111001', code: 'BT-DEMO01' },
  });
  assert.equal(portal.status, 200);
  assert.equal(portal.data.pet.name, 'لولو');
  assert.ok(portal.data.vaccinations.length >= 5);
  assert.ok(String(portal.data.qr).startsWith('data:image/png'));
  assert.equal(portal.data.siblings.length, 1); // ماكس
  const wrong = await call('/api/portal/rifq/login', {
    method: 'POST', body: { phone: '0599111001', code: 'BT-WRONG1' },
  });
  assert.equal(wrong.status, 401);
});
test('portal boarding request creates booking', async () => {
  const r = await call('/api/portal/rifq/boarding', {
    method: 'POST',
    body: { phone: '0599111001', code: 'BT-DEMO01', checkIn: addDays(todayISO(), 20), checkOut: addDays(todayISO(), 22) },
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.price.nights, 2);
  assert.ok(r.data.boarding.some((b: any) => b.check_in === addDays(todayISO(), 20)));
});
test('CSV reports carry BOM and Arabic headers', async () => {
  for (const name of ['pets', 'visits', 'vaccines-due', 'boarding', 'inventory']) {
    const r = await call(`/api/reports/${name}.csv`, { token });
    assert.equal(r.status, 200, name);
    // fetch().text() strips a BOM, so verify the raw UTF-8 BOM bytes instead.
    const raw = await fetch(`${base}/api/reports/${name}.csv`, { headers: { Authorization: `Bearer ${token}` } });
    const bytes = new Uint8Array(await raw.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], name);
    assert.match(r.headers.get('content-type') ?? '', /text\/csv/);
  }
  const pets = await call('/api/reports/pets.csv', { token });
  assert.ok(pets.text.includes('لولو'));
});
test('tenant isolation: second clinic sees none of the first clinic data', async () => {
  const reg = await call('/api/auth/register', {
    method: 'POST',
    body: { clinicName: 'عيادة أخرى', slug: 'other-clinic', name: 'طبيب آخر', email: 'other@baytara.app', password: 'password123' },
  });
  assert.equal(reg.status, 201);
  const t2 = reg.data.token;
  const pets = await call('/api/pets', { token: t2 });
  assert.equal(pets.data.pets.length, 0);
  const dash = await call('/api/dashboard', { token: t2 });
  assert.equal(dash.data.totalPets, 0);
  // Cross-tenant reads/writes by id must 404.
  assert.equal((await call(`/api/pets/${petId}`, { token: t2 })).status, 404);
  assert.equal((await call(`/api/visits/${visitId}`, { token: t2 })).status, 404);
  assert.equal((await call(`/api/inventory/${itemId}/adjust`, { method: 'POST', token: t2, body: { delta: 1 } })).status, 404);
  const portal = await call('/api/portal/other-clinic/login', {
    method: 'POST', body: { phone: '0599111001', code: 'BT-DEMO01' },
  });
  assert.equal(portal.status, 401);
});
test('audit log records actions', async () => {
  const r = await call('/api/audit', { token });
  assert.ok(r.data.audit.length >= 5);
  assert.ok(r.data.audit.some((a: any) => a.action === 'prescription.create'));
});
test('seed is idempotent', async () => {
  assert.equal(seedDemo(db), false);
  const pets = await call('/api/pets', { token });
  assert.ok(pets.data.pets.length >= 9); // 8 seed + نجمة, no duplicates
});
