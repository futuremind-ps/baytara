import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import type { Db } from './db.js';
import { hashPassword, signToken, verifyPassword, verifyToken, type TokenPayload } from './auth.js';
import {
  ageLabelAr, boardingCapacity, boardingPrice, buildCsv, calculateDose,
  datesOverlap, dewormingStatus, DOSAGE_DISCLAIMER_AR, DOSAGE_DISCLAIMER_EN,
  expiryStatus, FORMULARY, isDate, isSpecies, isValidPhone, isValidSlug,
  lifeStage, moneyAr, nextVaccineDue, normalizeArabic, normalizePhone, occupancyPct,
  petCode, searchKey, sizeFromWeight, stockStatus, todayISO, treatmentCost,
  vaccineByKey, vaccineSchedule, VACCINES, weightTrend,
  SPECIES_AR, type BoardingExtra, type BoardingSize, type Species,
} from './domain.js';

type Row = Record<string, unknown>;
const num = (v: unknown, d = 0): number => (Number.isFinite(Number(v)) ? Number(v) : d);
const int = (v: unknown, d = 0): number => Math.trunc(num(v, d));
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v.trim() : d);

declare global { namespace Express { interface Request { auth?: TokenPayload } } }

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const one = (sql: string, ...p: unknown[]): Row | undefined =>
    db.prepare(sql).get(...(p as never[])) as Row | undefined;
  const all = (sql: string, ...p: unknown[]): Row[] =>
    db.prepare(sql).all(...(p as never[])) as Row[];
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));

  // Notification channel abstraction: log-only by default. A WhatsApp Business /
  // SMS provider can implement this same shape later; Baytara never claims a
  // message was sent when it was only logged.
  const notify = (clinicId: number, template: string, recipient: string, body: string) =>
    run('INSERT INTO notifications (clinic_id, channel, recipient, template, body, status) VALUES (?,?,?,?,?,?)',
      clinicId, 'log', recipient, template, body, 'logged');
  const audit = (clinicId: number, userId: number | null, action: string, entity = '', entityId: number | null = null, detail = '') =>
    run('INSERT INTO audit_log (clinic_id, user_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?)',
      clinicId, userId, action, entity, entityId, detail);

  const clinicOf = (clinicId: number): Row => one('SELECT * FROM clinics WHERE id=?', clinicId) ?? {};
  const pubClinic = (c: Row) => ({
    id: c.id, name: c.name, slug: c.slug, city: c.city, currency: c.currency,
    phone: c.phone, address: c.address,
    boardingCapacity: c.boarding_capacity,
    boardingSmallMinor: c.boarding_small_minor, boardingMediumMinor: c.boarding_medium_minor,
    boardingLargeMinor: c.boarding_large_minor,
    vaccineReminderDays: c.vaccine_reminder_days, dewormIntervalDays: c.deworm_interval_days,
  });
  const ratesOf = (c: Row) => ({
    smallMinor: num(c.boarding_small_minor), mediumMinor: num(c.boarding_medium_minor),
    largeMinor: num(c.boarding_large_minor),
  });

  function petHistory(clinicId: number, petId: number) {
    return all('SELECT vaccine_key, given_date FROM vaccinations WHERE clinic_id=? AND pet_id=? ORDER BY given_date', clinicId, petId)
      .map((v) => ({ vaccineKey: String(v.vaccine_key), givenDate: String(v.given_date) }));
  }
  function decoratePet(clinic: Row, p: Row): Row {
    const today = todayISO();
    const species = (isSpecies(p.species) ? p.species : 'other') as Species;
    const birth = p.birth_date ? String(p.birth_date) : null;
    const schedule = vaccineSchedule(species, birth, petHistory(num(clinic.id), num(p.id)), today, num(clinic.vaccine_reminder_days, 30));
    const lastDeworm = one('SELECT MAX(given_date) AS d FROM dewormings WHERE clinic_id=? AND pet_id=?', clinic.id, p.id);
    const deworm = dewormingStatus(birth, lastDeworm?.d ? String(lastDeworm.d) : null, today, num(clinic.deworm_interval_days, 90));
    const owner = one('SELECT id, name, phone FROM owners WHERE clinic_id=? AND id=?', clinic.id, p.owner_id);
    return {
      ...p, speciesAr: SPECIES_AR[species], ageLabel: ageLabelAr(birth, today),
      lifeStage: lifeStage(species, birth, today),
      ownerName: owner?.name ?? '', ownerPhone: owner?.phone ?? '',
      schedule, deworm,
      vaccinesDue: schedule.filter((s) => s.status === 'overdue' || s.status === 'due').length,
      vaccinesOverdue: schedule.filter((s) => s.status === 'overdue').length,
    };
  }

  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const payload = token ? verifyToken(token) : null;
    if (!payload) return res.status(401).json({ error: 'يلزم تسجيل الدخول' });
    req.auth = payload; next();
  };
  const cid = (req: Request): number => req.auth!.clinicId;

  app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'baytara', version: '0.1.0' }));

  // ---------- Auth ----------
  app.post('/api/auth/register', (req, res) => {
    const clinicName = str(req.body?.clinicName); const slug = str(req.body?.slug).toLowerCase();
    const name = str(req.body?.name); const email = str(req.body?.email).toLowerCase();
    const password = str(req.body?.password);
    if (!clinicName || !name || !email.includes('@')) return res.status(400).json({ error: 'أدخل اسم العيادة والاسم والبريد الإلكتروني' });
    if (!isValidSlug(slug)) return res.status(400).json({ error: 'رابط العيادة: أحرف إنجليزية صغيرة وأرقام وشرطات' });
    if (password.length < 8) return res.status(400).json({ error: 'كلمة المرور 8 أحرف على الأقل' });
    if (one('SELECT id FROM clinics WHERE slug=?', slug)) return res.status(409).json({ error: 'رابط العيادة مستخدم من قبل' });
    if (one('SELECT id FROM users WHERE email=?', email)) return res.status(409).json({ error: 'البريد الإلكتروني مسجل من قبل' });
    const c = run('INSERT INTO clinics (name, slug, city, currency) VALUES (?,?,?,?)',
      clinicName, slug, str(req.body?.city), str(req.body?.currency, 'ILS') || 'ILS');
    const clinicId = num(c.lastInsertRowid);
    const u = run('INSERT INTO users (clinic_id, name, email, password_hash) VALUES (?,?,?,?)',
      clinicId, name, email, hashPassword(password));
    const userId = num(u.lastInsertRowid);
    audit(clinicId, userId, 'clinic.register', 'clinic', clinicId, clinicName);
    res.status(201).json({
      token: signToken({ sub: userId, clinicId, email, role: 'owner' }),
      user: { id: userId, name, email, role: 'owner' }, clinic: pubClinic(clinicOf(clinicId)),
    });
  });
  app.post('/api/auth/login', (req, res) => {
    const email = str(req.body?.email).toLowerCase(); const password = str(req.body?.password);
    const user = one('SELECT * FROM users WHERE email=?', email);
    if (!user || !verifyPassword(password, String(user.password_hash)))
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' });
    res.json({
      token: signToken({ sub: num(user.id), clinicId: num(user.clinic_id), email, role: String(user.role) }),
      user: { id: user.id, name: user.name, email, role: user.role },
      clinic: pubClinic(clinicOf(num(user.clinic_id))),
    });
  });
  app.post('/api/auth/logout', requireAuth, (_req, res) => res.json({ ok: true }));
  app.get('/api/me', requireAuth, (req, res) => {
    const user = one('SELECT id, name, email, role FROM users WHERE id=? AND clinic_id=?', req.auth!.sub, cid(req));
    if (!user) return res.status(401).json({ error: 'يلزم تسجيل الدخول' });
    res.json({ user, clinic: pubClinic(clinicOf(cid(req))) });
  });

  app.use('/api', (req, res, next) => {
    if (req.path.startsWith('/portal/') || req.path === '/health') return next();
    return requireAuth(req, res, next);
  });

  // ---------- Clinic settings ----------
  app.get('/api/clinic', (req, res) => res.json({ clinic: pubClinic(clinicOf(cid(req))) }));
  app.patch('/api/clinic', (req, res) => {
    const b = req.body ?? {}; const c = clinicOf(cid(req));
    const slug = str(b.slug, String(c.slug)).toLowerCase();
    if (!isValidSlug(slug)) return res.status(400).json({ error: 'رابط العيادة غير صالح' });
    if (one('SELECT id FROM clinics WHERE slug=? AND id<>?', slug, cid(req)))
      return res.status(409).json({ error: 'رابط العيادة مستخدم من قبل' });
    run(`UPDATE clinics SET name=?, slug=?, city=?, currency=?, phone=?, address=?,
      boarding_capacity=?, boarding_small_minor=?, boarding_medium_minor=?, boarding_large_minor=?,
      vaccine_reminder_days=?, deworm_interval_days=? WHERE id=?`,
      str(b.name, String(c.name)), slug, str(b.city, String(c.city)), str(b.currency, String(c.currency)),
      str(b.phone, String(c.phone)), str(b.address, String(c.address)),
      Math.max(0, int(b.boardingCapacity, num(c.boarding_capacity))),
      Math.max(0, int(b.boardingSmallMinor, num(c.boarding_small_minor))),
      Math.max(0, int(b.boardingMediumMinor, num(c.boarding_medium_minor))),
      Math.max(0, int(b.boardingLargeMinor, num(c.boarding_large_minor))),
      Math.min(90, Math.max(0, int(b.vaccineReminderDays, num(c.vaccine_reminder_days)))),
      Math.min(365, Math.max(7, int(b.dewormIntervalDays, num(c.deworm_interval_days)))),
      cid(req));
    audit(cid(req), req.auth!.sub, 'clinic.update', 'clinic', cid(req));
    res.json({ clinic: pubClinic(clinicOf(cid(req))) });
  });

  // ---------- Owners ----------
  app.get('/api/owners', (req, res) => {
    const q = normalizeArabic(str(req.query.q));
    let rows = all(`SELECT o.*, (SELECT COUNT(*) FROM pets p WHERE p.clinic_id=o.clinic_id AND p.owner_id=o.id) AS pet_count
      FROM owners o WHERE o.clinic_id=? ORDER BY o.name`, cid(req));
    if (q) rows = rows.filter((r) => String(r.search_key).includes(q));
    res.json({ owners: rows });
  });
  app.post('/api/owners', (req, res) => {
    const b = req.body ?? {}; const name = str(b.name); const phoneRaw = str(b.phone);
    if (!name) return res.status(400).json({ error: 'اسم المالك مطلوب' });
    if (!isValidPhone(phoneRaw)) return res.status(400).json({ error: 'رقم الهاتف غير صالح' });
    const phone = normalizePhone(phoneRaw);
    if (one('SELECT id FROM owners WHERE clinic_id=? AND phone=?', cid(req), phone))
      return res.status(409).json({ error: 'يوجد مالك بهذا الرقم أصلًا' });
    const r = run(`INSERT INTO owners (clinic_id, name, phone, email, address, notes, search_key)
      VALUES (?,?,?,?,?,?,?)`, cid(req), name, phone, str(b.email), str(b.address), str(b.notes),
      searchKey(name, phone));
    audit(cid(req), req.auth!.sub, 'owner.create', 'owner', num(r.lastInsertRowid), name);
    res.status(201).json({ owner: one('SELECT * FROM owners WHERE clinic_id=? AND id=?', cid(req), r.lastInsertRowid) });
  });
  app.get('/api/owners/:id', (req, res) => {
    const clinic = clinicOf(cid(req));
    const o = one('SELECT * FROM owners WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!o) return res.status(404).json({ error: 'المالك غير موجود' });
    const pets = all('SELECT * FROM pets WHERE clinic_id=? AND owner_id=? ORDER BY name', cid(req), o.id)
      .map((p) => decoratePet(clinic, p));
    const visits = all(`SELECT v.*, p.name AS pet_name FROM visits v
      JOIN pets p ON p.id=v.pet_id AND p.clinic_id=v.clinic_id
      WHERE v.clinic_id=? AND v.owner_id=? ORDER BY v.visit_date DESC LIMIT 50`, cid(req), o.id);
    const boarding = all(`SELECT b.*, p.name AS pet_name FROM boarding b
      JOIN pets p ON p.id=b.pet_id AND p.clinic_id=b.clinic_id
      WHERE b.clinic_id=? AND b.owner_id=? ORDER BY b.check_in DESC LIMIT 30`, cid(req), o.id);
    res.json({ owner: o, pets, visits, boarding });
  });
  app.patch('/api/owners/:id', (req, res) => {
    const o = one('SELECT * FROM owners WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!o) return res.status(404).json({ error: 'المالك غير موجود' });
    const b = req.body ?? {};
    const phone = b.phone ? normalizePhone(str(b.phone)) : String(o.phone);
    if (!isValidPhone(phone)) return res.status(400).json({ error: 'رقم الهاتف غير صالح' });
    if (one('SELECT id FROM owners WHERE clinic_id=? AND phone=? AND id<>?', cid(req), phone, o.id))
      return res.status(409).json({ error: 'يوجد مالك بهذا الرقم أصلًا' });
    const name = str(b.name, String(o.name));
    run(`UPDATE owners SET name=?, phone=?, email=?, address=?, notes=?, search_key=?
      WHERE clinic_id=? AND id=?`, name, phone, str(b.email, String(o.email)),
      str(b.address, String(o.address)), str(b.notes, String(o.notes)), searchKey(name, phone), cid(req), o.id);
    res.json({ owner: one('SELECT * FROM owners WHERE clinic_id=? AND id=?', cid(req), o.id) });
  });
  app.delete('/api/owners/:id', (req, res) => {
    const o = one('SELECT * FROM owners WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!o) return res.status(404).json({ error: 'المالك غير موجود' });
    const pets = one('SELECT COUNT(*) AS c FROM pets WHERE clinic_id=? AND owner_id=?', cid(req), o.id);
    if (num(pets?.c) > 0) return res.status(409).json({ error: 'لا يمكن حذف مالك لديه حيوانات مسجلة' });
    run('DELETE FROM owners WHERE clinic_id=? AND id=?', cid(req), o.id);
    audit(cid(req), req.auth!.sub, 'owner.delete', 'owner', num(o.id));
    res.json({ ok: true });
  });

  // ---------- Pets ----------
  app.get('/api/pets', (req, res) => {
    const clinic = clinicOf(cid(req));
    const q = normalizeArabic(str(req.query.q));
    const species = str(req.query.species);
    let rows = all('SELECT * FROM pets WHERE clinic_id=? ORDER BY name', cid(req))
      .map((p) => decoratePet(clinic, p));
    if (species) rows = rows.filter((p) => p.species === species);
    if (q) rows = rows.filter((p) => String(p.search_key).includes(q) || normalizeArabic(String(p.code)).includes(q));
    res.json({ pets: rows });
  });
  app.post('/api/pets', (req, res) => {
    const b = req.body ?? {};
    const owner = one('SELECT * FROM owners WHERE clinic_id=? AND id=?', cid(req), int(b.ownerId));
    if (!owner) return res.status(404).json({ error: 'المالك غير موجود' });
    const name = str(b.name);
    if (!name) return res.status(400).json({ error: 'اسم الحيوان مطلوب' });
    const species: Species = isSpecies(b.species) ? b.species : 'dog';
    let code = petCode(Date.now() % 100000000 + Math.floor(Math.random() * 997));
    while (one('SELECT id FROM pets WHERE clinic_id=? AND code=?', cid(req), code))
      code = petCode(Math.floor(Math.random() * 100000000));
    const r = run(`INSERT INTO pets (clinic_id, owner_id, name, code, species, breed, sex,
      birth_date, weight_kg, allergies, neutered, notes, search_key)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, cid(req), owner.id, name, code, species,
      str(b.breed), str(b.sex), isDate(b.birthDate) ? b.birthDate : null,
      b.weightKg ? num(b.weightKg) : null, str(b.allergies), b.neutered ? 1 : 0, str(b.notes),
      searchKey(name, code, str(b.breed), SPECIES_AR[species], String(owner.name)));
    audit(cid(req), req.auth!.sub, 'pet.create', 'pet', num(r.lastInsertRowid), `${name} (${code})`);
    res.status(201).json({
      pet: decoratePet(clinicOf(cid(req)), one('SELECT * FROM pets WHERE clinic_id=? AND id=?', cid(req), r.lastInsertRowid)!),
    });
  });
  app.get('/api/pets/:id', (req, res) => {
    const clinic = clinicOf(cid(req));
    const p = one('SELECT * FROM pets WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!p) return res.status(404).json({ error: 'الحيوان غير موجود' });
    const visits = all('SELECT * FROM visits WHERE clinic_id=? AND pet_id=? ORDER BY visit_date DESC', cid(req), p.id);
    const prescriptions = all('SELECT * FROM prescriptions WHERE clinic_id=? AND pet_id=? ORDER BY created_at DESC', cid(req), p.id);
    const vaccinations = all('SELECT * FROM vaccinations WHERE clinic_id=? AND pet_id=? ORDER BY given_date DESC', cid(req), p.id);
    const dewormings = all('SELECT * FROM dewormings WHERE clinic_id=? AND pet_id=? ORDER BY given_date DESC', cid(req), p.id);
    const boarding = all('SELECT * FROM boarding WHERE clinic_id=? AND pet_id=? ORDER BY check_in DESC', cid(req), p.id);
    const weights = visits.filter((v) => v.weight_kg)
      .map((v) => ({ date: String(v.visit_date), weightKg: num(v.weight_kg) }));
    res.json({
      pet: decoratePet(clinic, p), visits, prescriptions, vaccinations, dewormings, boarding,
      trend: weightTrend(weights),
    });
  });
  app.patch('/api/pets/:id', (req, res) => {
    const p = one('SELECT * FROM pets WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!p) return res.status(404).json({ error: 'الحيوان غير موجود' });
    const b = req.body ?? {};
    const name = str(b.name, String(p.name));
    const species: Species = isSpecies(b.species) ? b.species : (p.species as Species);
    const owner = one('SELECT name FROM owners WHERE clinic_id=? AND id=?', cid(req), p.owner_id);
    run(`UPDATE pets SET name=?, species=?, breed=?, sex=?, birth_date=?, weight_kg=?,
      allergies=?, neutered=?, notes=?, search_key=? WHERE clinic_id=? AND id=?`,
      name, species, str(b.breed, String(p.breed)), str(b.sex, String(p.sex)),
      isDate(b.birthDate) ? b.birthDate : p.birth_date,
      b.weightKg !== undefined ? (b.weightKg ? num(b.weightKg) : null) : p.weight_kg,
      str(b.allergies, String(p.allergies)),
      b.neutered === undefined ? p.neutered : b.neutered ? 1 : 0,
      str(b.notes, String(p.notes)),
      searchKey(name, String(p.code), str(b.breed, String(p.breed)), SPECIES_AR[species], String(owner?.name ?? '')),
      cid(req), p.id);
    res.json({ pet: decoratePet(clinicOf(cid(req)), one('SELECT * FROM pets WHERE clinic_id=? AND id=?', cid(req), p.id)!) });
  });
  app.delete('/api/pets/:id', (req, res) => {
    const p = one('SELECT * FROM pets WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!p) return res.status(404).json({ error: 'الحيوان غير موجود' });
    const refs = one(`SELECT (SELECT COUNT(*) FROM visits WHERE clinic_id=? AND pet_id=?)
      + (SELECT COUNT(*) FROM boarding WHERE clinic_id=? AND pet_id=?) AS c`, cid(req), p.id, cid(req), p.id);
    if (num(refs?.c) > 0) return res.status(409).json({ error: 'لا يمكن حذف حيوان لديه زيارات أو إقامات — احتفظ بسجله الطبي' });
    run('DELETE FROM vaccinations WHERE clinic_id=? AND pet_id=?', cid(req), p.id);
    run('DELETE FROM dewormings WHERE clinic_id=? AND pet_id=?', cid(req), p.id);
    run('DELETE FROM pets WHERE clinic_id=? AND id=?', cid(req), p.id);
    audit(cid(req), req.auth!.sub, 'pet.delete', 'pet', num(p.id));
    res.json({ ok: true });
  });
  app.get('/api/pets/:id/vaccine-card', async (req, res) => {
    const clinic = clinicOf(cid(req));
    const p = one('SELECT * FROM pets WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!p) return res.status(404).json({ error: 'الحيوان غير موجود' });
    const vaccinations = all('SELECT * FROM vaccinations WHERE clinic_id=? AND pet_id=? ORDER BY given_date', cid(req), p.id);
    const portalPath = `/owner/${clinic.slug}`;
    const qr = await QRCode.toDataURL(`${portalPath} ${p.code}`, { width: 320, margin: 1 });
    res.json({ pet: decoratePet(clinic, p), clinic: pubClinic(clinic), vaccinations, qr, portalPath });
  });

  // ---------- Formulary & dosage calculator ----------
  app.get('/api/formulary', (_req, res) => res.json({
    drugs: FORMULARY, vaccines: VACCINES,
    disclaimerAr: DOSAGE_DISCLAIMER_AR, disclaimerEn: DOSAGE_DISCLAIMER_EN,
  }));
  app.post('/api/dosage/calculate', (req, res) => {
    const species = isSpecies(req.body?.species) ? req.body.species : null;
    if (!species) return res.status(400).json({ error: 'اختر النوع (كلب/قط…)' });
    const result = calculateDose(
      str(req.body?.drugKey), species, num(req.body?.weightKg),
      req.body?.mgPerKg !== undefined && req.body?.mgPerKg !== '' ? num(req.body.mgPerKg) : undefined);
    if (!result.ok) return res.status(result.reason === 'contraindicated' ? 422 : 400).json({ error: result.message, result });
    res.json({ result });
  });

  // ---------- Visits (SOAP-lite) & prescriptions ----------
  app.get('/api/visits', (req, res) => {
    const q = normalizeArabic(str(req.query.q));
    let rows = all(`SELECT v.*, p.name AS pet_name, p.code AS pet_code, p.species, o.name AS owner_name
      FROM visits v JOIN pets p ON p.id=v.pet_id AND p.clinic_id=v.clinic_id
      JOIN owners o ON o.id=v.owner_id AND o.clinic_id=v.clinic_id
      WHERE v.clinic_id=? ORDER BY v.visit_date DESC, v.id DESC LIMIT 200`, cid(req));
    if (req.query.petId) rows = rows.filter((r) => num(r.pet_id) === int(req.query.petId));
    if (q) rows = rows.filter((r) => normalizeArabic(
      `${r.pet_name} ${r.owner_name} ${r.reason} ${r.assessment}`).includes(q));
    res.json({ visits: rows });
  });
  app.post('/api/visits', (req, res) => {
    const b = req.body ?? {};
    const pet = one('SELECT * FROM pets WHERE clinic_id=? AND id=?', cid(req), int(b.petId));
    if (!pet) return res.status(404).json({ error: 'الحيوان غير موجود' });
    const date = isDate(b.visitDate) ? b.visitDate : todayISO();
    const r = run(`INSERT INTO visits (clinic_id, pet_id, owner_id, visit_date, vet_name, reason,
      subjective, objective, assessment, plan, weight_kg, temp_c, fee_minor, status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, cid(req), pet.id, pet.owner_id, date,
      str(b.vetName), str(b.reason), str(b.subjective), str(b.objective),
      str(b.assessment), str(b.plan), b.weightKg ? num(b.weightKg) : null,
      b.tempC ? num(b.tempC) : null, Math.max(0, int(b.feeMinor)),
      str(b.status, 'done') === 'open' ? 'open' : 'done');
    if (b.weightKg) run('UPDATE pets SET weight_kg=? WHERE clinic_id=? AND id=?', num(b.weightKg), cid(req), pet.id);
    audit(cid(req), req.auth!.sub, 'visit.create', 'visit', num(r.lastInsertRowid), String(pet.name));
    res.status(201).json({ visit: one('SELECT * FROM visits WHERE clinic_id=? AND id=?', cid(req), r.lastInsertRowid) });
  });
  app.get('/api/visits/:id', (req, res) => {
    const v = one(`SELECT v.*, p.name AS pet_name, p.code AS pet_code, p.species, p.weight_kg AS pet_weight_kg,
        p.allergies, o.name AS owner_name, o.phone AS owner_phone
      FROM visits v JOIN pets p ON p.id=v.pet_id AND p.clinic_id=v.clinic_id
      JOIN owners o ON o.id=v.owner_id AND o.clinic_id=v.clinic_id
      WHERE v.clinic_id=? AND v.id=?`, cid(req), int(req.params.id));
    if (!v) return res.status(404).json({ error: 'الزيارة غير موجودة' });
    const prescriptions = all('SELECT * FROM prescriptions WHERE clinic_id=? AND visit_id=? ORDER BY id', cid(req), v.id);
    const cost = treatmentCost([
      { name: 'أجرة الكشف', qty: 1, unitPriceMinor: num(v.fee_minor) },
      ...prescriptions.map((p) => ({ name: String(p.drug_name), qty: 1, unitPriceMinor: num(p.price_minor) })),
    ]);
    res.json({ visit: v, prescriptions, cost, disclaimerAr: DOSAGE_DISCLAIMER_AR });
  });
  app.patch('/api/visits/:id', (req, res) => {
    const v = one('SELECT * FROM visits WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!v) return res.status(404).json({ error: 'الزيارة غير موجودة' });
    const b = req.body ?? {};
    run(`UPDATE visits SET visit_date=?, vet_name=?, reason=?, subjective=?, objective=?,
      assessment=?, plan=?, weight_kg=?, temp_c=?, fee_minor=?, status=? WHERE clinic_id=? AND id=?`,
      isDate(b.visitDate) ? b.visitDate : v.visit_date, str(b.vetName, String(v.vet_name)),
      str(b.reason, String(v.reason)), str(b.subjective, String(v.subjective)),
      str(b.objective, String(v.objective)), str(b.assessment, String(v.assessment)),
      str(b.plan, String(v.plan)), b.weightKg ? num(b.weightKg) : v.weight_kg,
      b.tempC ? num(b.tempC) : v.temp_c, Math.max(0, int(b.feeMinor, num(v.fee_minor))),
      str(b.status, String(v.status)) === 'open' ? 'open' : 'done', cid(req), v.id);
    res.json({ visit: one('SELECT * FROM visits WHERE clinic_id=? AND id=?', cid(req), v.id) });
  });
  app.post('/api/visits/:id/prescriptions', (req, res) => {
    const v = one('SELECT * FROM visits WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!v) return res.status(404).json({ error: 'الزيارة غير موجودة' });
    const pet = one('SELECT * FROM pets WHERE clinic_id=? AND id=?', cid(req), v.pet_id)!;
    const b = req.body ?? {};
    // The vet must explicitly acknowledge verifying the dose — the calculator
    // is a reference aid, never an authority.
    if (b.vetVerified !== true)
      return res.status(400).json({ error: `يلزم تأكيد الطبيب أنه تحقق من الجرعة. ${DOSAGE_DISCLAIMER_AR}` });
    const weightKg = b.weightKg ? num(b.weightKg) : num(v.weight_kg ?? pet.weight_kg);
    const species = (isSpecies(pet.species) ? pet.species : 'other') as Species;
    const dose = calculateDose(str(b.drugKey), species, weightKg,
      b.mgPerKg !== undefined && b.mgPerKg !== '' ? num(b.mgPerKg) : undefined);
    if (!dose.ok) return res.status(dose.reason === 'contraindicated' ? 422 : 400).json({ error: dose.message, result: dose });
    const r = run(`INSERT INTO prescriptions (clinic_id, visit_id, pet_id, drug_key, drug_name,
      dose_mg, mg_per_kg, frequency, duration_days, route, instructions, price_minor, vet_verified)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)`, cid(req), v.id, pet.id, dose.drug.key, dose.drug.nameAr,
      dose.doseMg, dose.chosenMgPerKg, str(b.frequency, dose.drug.frequencyAr),
      Math.max(0, int(b.durationDays)), str(b.route, dose.drug.routeAr),
      str(b.instructions), Math.max(0, int(b.priceMinor)));
    audit(cid(req), req.auth!.sub, 'prescription.create', 'prescription', num(r.lastInsertRowid),
      `${dose.drug.nameAr} ${dose.doseMg}mg لـ${pet.name}`);
    res.status(201).json({
      prescription: one('SELECT * FROM prescriptions WHERE clinic_id=? AND id=?', cid(req), r.lastInsertRowid),
      dose,
    });
  });
  app.delete('/api/prescriptions/:id', (req, res) => {
    const r = run('DELETE FROM prescriptions WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'الوصفة غير موجودة' });
    res.json({ ok: true });
  });

  // ---------- Vaccinations & deworming ----------
  function dueList(clinic: Row) {
    const today = todayISO();
    const pets = all('SELECT * FROM pets WHERE clinic_id=? ORDER BY name', clinic.id);
    const vaccines: Row[] = [];
    const deworms: Row[] = [];
    for (const p of pets) {
      const dec = decoratePet(clinic, p);
      for (const s of dec.schedule as Row[]) {
        if (s.status === 'overdue' || s.status === 'due')
          vaccines.push({
            petId: p.id, petName: p.name, petCode: p.code, species: p.species,
            ownerName: dec.ownerName, ownerPhone: dec.ownerPhone, ...s,
          });
      }
      const d = dec.deworm as Row;
      if (d.status === 'overdue' || d.status === 'due')
        deworms.push({
          petId: p.id, petName: p.name, petCode: p.code, species: p.species,
          ownerName: dec.ownerName, ownerPhone: dec.ownerPhone, ...d,
        });
    }
    const byDue = (a: Row, b: Row) => String(a.dueDate ?? a.nextDue).localeCompare(String(b.dueDate ?? b.nextDue));
    void today;
    return { vaccines: vaccines.sort(byDue), deworms: deworms.sort(byDue) };
  }
  app.get('/api/vaccines/due', (req, res) => res.json(dueList(clinicOf(cid(req)))));
  app.post('/api/vaccines/remind', (req, res) => {
    const clinic = clinicOf(cid(req));
    const { vaccines, deworms } = dueList(clinic);
    let logged = 0;
    for (const v of vaccines) {
      notify(cid(req), 'vaccine_due', String(v.ownerPhone),
        `مرحبًا ${v.ownerName}، تطعيم «${v.nameAr}» لحيوانك ${v.petName} ${v.status === 'overdue' ? 'متأخر' : 'مستحق'} (الموعد: ${v.dueDate}) في ${clinic.name}. احجز موعدًا قريبًا.`);
      logged++;
    }
    for (const d of deworms) {
      notify(cid(req), 'deworm_due', String(d.ownerPhone),
        `مرحبًا ${d.ownerName}، جرعة طرد الديدان لحيوانك ${d.petName} ${d.status === 'overdue' ? 'متأخرة' : 'مستحقة'} (الموعد: ${d.nextDue}) في ${clinic.name}.`);
      logged++;
    }
    audit(cid(req), req.auth!.sub, 'reminders.log', 'notification', null, `${logged} تذكيرًا (سجل فقط)`);
    res.json({ ok: true, logged, note: 'سُجّلت التذكيرات في سجل الإشعارات فقط — لم تُرسل أي رسالة فعلية.' });
  });
  app.post('/api/pets/:id/vaccinations', (req, res) => {
    const pet = one('SELECT * FROM pets WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!pet) return res.status(404).json({ error: 'الحيوان غير موجود' });
    const def = vaccineByKey(str(req.body?.vaccineKey));
    if (!def) return res.status(400).json({ error: 'اختر تطعيمًا من القائمة' });
    if (!def.species.includes(pet.species as Species))
      return res.status(400).json({ error: `تطعيم ${def.nameAr} لا ينطبق على ${SPECIES_AR[pet.species as Species] ?? pet.species}` });
    const given = isDate(req.body?.givenDate) ? req.body.givenDate : todayISO();
    const prior = num(one('SELECT COUNT(*) AS c FROM vaccinations WHERE clinic_id=? AND pet_id=? AND vaccine_key=?',
      cid(req), pet.id, def.key)?.c);
    const nextDue = nextVaccineDue(def, pet.birth_date ? String(pet.birth_date) : null, given, prior + 1);
    const r = run(`INSERT INTO vaccinations (clinic_id, pet_id, vaccine_key, vaccine_name,
      given_date, next_due_date, batch, notes, price_minor) VALUES (?,?,?,?,?,?,?,?,?)`,
      cid(req), pet.id, def.key, def.nameAr, given, nextDue,
      str(req.body?.batch), str(req.body?.notes), Math.max(0, int(req.body?.priceMinor)));
    audit(cid(req), req.auth!.sub, 'vaccination.create', 'vaccination', num(r.lastInsertRowid), `${def.nameAr} لـ${pet.name}`);
    const owner = one('SELECT name, phone FROM owners WHERE clinic_id=? AND id=?', cid(req), pet.owner_id);
    notify(cid(req), 'vaccination_done', String(owner?.phone ?? ''),
      `تم تطعيم ${pet.name} بـ«${def.nameAr}» في ${clinicOf(cid(req)).name}. الموعد القادم: ${nextDue}.`);
    res.status(201).json({
      vaccination: one('SELECT * FROM vaccinations WHERE clinic_id=? AND id=?', cid(req), r.lastInsertRowid),
      pet: decoratePet(clinicOf(cid(req)), pet),
    });
  });
  app.delete('/api/vaccinations/:id', (req, res) => {
    const r = run('DELETE FROM vaccinations WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'سجل التطعيم غير موجود' });
    res.json({ ok: true });
  });
  app.post('/api/pets/:id/dewormings', (req, res) => {
    const clinic = clinicOf(cid(req));
    const pet = one('SELECT * FROM pets WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!pet) return res.status(404).json({ error: 'الحيوان غير موجود' });
    const given = isDate(req.body?.givenDate) ? req.body.givenDate : todayISO();
    const status = dewormingStatus(pet.birth_date ? String(pet.birth_date) : null, given, given, num(clinic.deworm_interval_days, 90));
    const r = run(`INSERT INTO dewormings (clinic_id, pet_id, given_date, next_due_date, product, notes)
      VALUES (?,?,?,?,?,?)`, cid(req), pet.id, given, status.nextDue,
      str(req.body?.product), str(req.body?.notes));
    audit(cid(req), req.auth!.sub, 'deworming.create', 'deworming', num(r.lastInsertRowid), String(pet.name));
    res.status(201).json({
      deworming: one('SELECT * FROM dewormings WHERE clinic_id=? AND id=?', cid(req), r.lastInsertRowid),
      pet: decoratePet(clinic, pet),
    });
  });

  // ---------- Boarding ----------
  function overlapping(clinicId: number, checkIn: string, checkOut: string, excludeId = 0): Row[] {
    return all(`SELECT * FROM boarding WHERE clinic_id=? AND status IN ('booked','checked_in') AND id<>?`,
      clinicId, excludeId)
      .filter((b) => datesOverlap(checkIn, checkOut, String(b.check_in), String(b.check_out)));
  }
  function parseExtras(v: unknown): BoardingExtra[] {
    if (!Array.isArray(v)) return [];
    return v.slice(0, 20).map((e) => {
      const o = (e ?? {}) as Record<string, unknown>;
      return { name: str(o.name, 'إضافة'), priceMinor: Math.max(0, int(o.priceMinor)), qty: Math.max(1, int(o.qty, 1)) };
    }).filter((e) => e.name);
  }
  app.get('/api/boarding', (req, res) => {
    const clinic = clinicOf(cid(req));
    const rows = all(`SELECT b.*, p.name AS pet_name, p.code AS pet_code, p.species, o.name AS owner_name, o.phone AS owner_phone
      FROM boarding b JOIN pets p ON p.id=b.pet_id AND p.clinic_id=b.clinic_id
      JOIN owners o ON o.id=b.owner_id AND o.clinic_id=b.clinic_id
      WHERE b.clinic_id=? ORDER BY b.check_in DESC, b.id DESC LIMIT 200`, cid(req))
      .map((b): Row => ({ ...b, extras: JSON.parse(String(b.extras_json || '[]')) as BoardingExtra[] }));
    const today = todayISO();
    const inHouse = rows.filter((b) =>
      (b.status === 'checked_in' || b.status === 'booked') &&
      String(b.check_in) <= today && today < String(b.check_out)).length;
    res.json({
      boarding: rows, capacity: num(clinic.boarding_capacity), inHouseToday: inHouse,
      occupancyPct: occupancyPct(num(clinic.boarding_capacity), inHouse), rates: ratesOf(clinic),
    });
  });
  app.post('/api/boarding', (req, res) => {
    const clinic = clinicOf(cid(req));
    const b = req.body ?? {};
    const pet = one('SELECT * FROM pets WHERE clinic_id=? AND id=?', cid(req), int(b.petId));
    if (!pet) return res.status(404).json({ error: 'الحيوان غير موجود' });
    const checkIn = str(b.checkIn); const checkOut = str(b.checkOut);
    const size: BoardingSize = ['small', 'medium', 'large'].includes(str(b.size))
      ? str(b.size) as BoardingSize : sizeFromWeight(num(pet.weight_kg, 10));
    const extras = parseExtras(b.extras);
    const price = boardingPrice(checkIn, checkOut, size, ratesOf(clinic), extras);
    if (!price.ok) return res.status(400).json({ error: price.message });
    const cap = boardingCapacity(num(clinic.boarding_capacity), overlapping(cid(req), checkIn, checkOut).length);
    if (!cap.ok) return res.status(409).json({ error: cap.message, remaining: 0 });
    const r = run(`INSERT INTO boarding (clinic_id, pet_id, owner_id, check_in, check_out, size,
      nights, nightly_minor, extras_json, extras_minor, total_minor, status, feeding_notes, notes)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,'booked',?,?)`, cid(req), pet.id, pet.owner_id, checkIn, checkOut, size,
      price.nights, price.nightlyMinor, JSON.stringify(extras), price.extrasMinor, price.totalMinor,
      str(b.feedingNotes), str(b.notes));
    audit(cid(req), req.auth!.sub, 'boarding.create', 'boarding', num(r.lastInsertRowid),
      `${pet.name}: ${checkIn} ← ${checkOut}`);
    const owner = one('SELECT name, phone FROM owners WHERE clinic_id=? AND id=?', cid(req), pet.owner_id);
    notify(cid(req), 'boarding_booked', String(owner?.phone ?? ''),
      `تم حجز إقامة ${pet.name} في ${clinic.name} من ${checkIn} إلى ${checkOut} (${price.nights} ليلة، ${moneyAr(price.totalMinor, String(clinic.currency))}).`);
    res.status(201).json({
      boarding: one('SELECT * FROM boarding WHERE clinic_id=? AND id=?', cid(req), r.lastInsertRowid),
      price, remaining: cap.remaining - 1,
    });
  });
  app.patch('/api/boarding/:id', (req, res) => {
    const clinic = clinicOf(cid(req));
    const row = one('SELECT * FROM boarding WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!row) return res.status(404).json({ error: 'حجز الإقامة غير موجود' });
    const b = req.body ?? {};
    const status = str(b.status, String(row.status));
    if (!['booked', 'checked_in', 'checked_out', 'cancelled'].includes(status))
      return res.status(400).json({ error: 'حالة إقامة غير صالحة' });
    const checkIn = isDate(b.checkIn) ? b.checkIn : String(row.check_in);
    const checkOut = isDate(b.checkOut) ? b.checkOut : String(row.check_out);
    const size = (['small', 'medium', 'large'].includes(str(b.size)) ? str(b.size) : String(row.size)) as BoardingSize;
    const extras = b.extras !== undefined ? parseExtras(b.extras)
      : JSON.parse(String(row.extras_json || '[]')) as BoardingExtra[];
    const price = boardingPrice(checkIn, checkOut, size, ratesOf(clinic), extras);
    if (!price.ok) return res.status(400).json({ error: price.message });
    if (status === 'booked' || status === 'checked_in') {
      const cap = boardingCapacity(num(clinic.boarding_capacity),
        overlapping(cid(req), checkIn, checkOut, num(row.id)).length);
      if (!cap.ok) return res.status(409).json({ error: cap.message, remaining: 0 });
    }
    run(`UPDATE boarding SET check_in=?, check_out=?, size=?, nights=?, nightly_minor=?,
      extras_json=?, extras_minor=?, total_minor=?, status=?, feeding_notes=?, notes=?
      WHERE clinic_id=? AND id=?`, checkIn, checkOut, size, price.nights, price.nightlyMinor,
      JSON.stringify(extras), price.extrasMinor, price.totalMinor, status,
      str(b.feedingNotes, String(row.feeding_notes)), str(b.notes, String(row.notes)), cid(req), row.id);
    audit(cid(req), req.auth!.sub, 'boarding.update', 'boarding', num(row.id), status);
    res.json({ boarding: one('SELECT * FROM boarding WHERE clinic_id=? AND id=?', cid(req), row.id), price });
  });
  app.delete('/api/boarding/:id', (req, res) => {
    const r = run(`UPDATE boarding SET status='cancelled' WHERE clinic_id=? AND id=? AND status IN ('booked','checked_in')`,
      cid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'حجز إقامة نشط غير موجود' });
    audit(cid(req), req.auth!.sub, 'boarding.cancel', 'boarding', int(req.params.id));
    res.json({ ok: true });
  });

  // ---------- Inventory-lite ----------
  const decorateItem = (i: Row): Row => ({
    ...i,
    stockStatus: stockStatus(num(i.stock_qty), num(i.reorder_level)),
    expiryStatus: expiryStatus(i.expiry_date ? String(i.expiry_date) : null, todayISO()),
  });
  app.get('/api/inventory', (req, res) => {
    const q = normalizeArabic(str(req.query.q));
    let rows = all('SELECT * FROM inventory WHERE clinic_id=? AND active=1 ORDER BY category, name', cid(req))
      .map(decorateItem);
    if (q) rows = rows.filter((r) => String(r.search_key).includes(q));
    if (str(req.query.filter) === 'low') rows = rows.filter((r) => r.stockStatus !== 'ok');
    res.json({ items: rows, lowCount: rows.filter((r) => r.stockStatus !== 'ok').length });
  });
  app.post('/api/inventory', (req, res) => {
    const b = req.body ?? {}; const name = str(b.name);
    if (!name) return res.status(400).json({ error: 'اسم الصنف مطلوب' });
    const category = ['med', 'food', 'supply'].includes(str(b.category)) ? str(b.category) : 'med';
    const r = run(`INSERT INTO inventory (clinic_id, name, category, unit, stock_qty,
      reorder_level, price_minor, expiry_date, search_key) VALUES (?,?,?,?,?,?,?,?,?)`,
      cid(req), name, category, str(b.unit, 'حبة') || 'حبة',
      Math.max(0, num(b.stockQty)), Math.max(0, num(b.reorderLevel, 5)),
      Math.max(0, int(b.priceMinor)), isDate(b.expiryDate) ? b.expiryDate : null,
      searchKey(name, category));
    audit(cid(req), req.auth!.sub, 'inventory.create', 'inventory', num(r.lastInsertRowid), name);
    res.status(201).json({ item: decorateItem(one('SELECT * FROM inventory WHERE clinic_id=? AND id=?', cid(req), r.lastInsertRowid)!) });
  });
  app.patch('/api/inventory/:id', (req, res) => {
    const item = one('SELECT * FROM inventory WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!item) return res.status(404).json({ error: 'الصنف غير موجود' });
    const b = req.body ?? {}; const name = str(b.name, String(item.name));
    run(`UPDATE inventory SET name=?, category=?, unit=?, stock_qty=?, reorder_level=?,
      price_minor=?, expiry_date=?, search_key=? WHERE clinic_id=? AND id=?`,
      name, ['med', 'food', 'supply'].includes(str(b.category)) ? str(b.category) : item.category,
      str(b.unit, String(item.unit)),
      b.stockQty !== undefined ? Math.max(0, num(b.stockQty)) : item.stock_qty,
      b.reorderLevel !== undefined ? Math.max(0, num(b.reorderLevel)) : item.reorder_level,
      Math.max(0, int(b.priceMinor, num(item.price_minor))),
      isDate(b.expiryDate) ? b.expiryDate : item.expiry_date,
      searchKey(name), cid(req), item.id);
    res.json({ item: decorateItem(one('SELECT * FROM inventory WHERE clinic_id=? AND id=?', cid(req), item.id)!) });
  });
  app.post('/api/inventory/:id/adjust', (req, res) => {
    const item = one('SELECT * FROM inventory WHERE clinic_id=? AND id=? AND active=1', cid(req), int(req.params.id));
    if (!item) return res.status(404).json({ error: 'الصنف غير موجود' });
    const delta = num(req.body?.delta);
    if (!delta) return res.status(400).json({ error: 'أدخل كمية التعديل (+ استلام / − صرف)' });
    const next = num(item.stock_qty) + delta;
    if (next < 0) return res.status(400).json({ error: 'المخزون لا يكفي لهذا الصرف' });
    run('UPDATE inventory SET stock_qty=? WHERE clinic_id=? AND id=?', next, cid(req), item.id);
    audit(cid(req), req.auth!.sub, 'inventory.adjust', 'inventory', num(item.id),
      `${item.name}: ${delta > 0 ? '+' : ''}${delta} ← ${next}`);
    const updated = decorateItem(one('SELECT * FROM inventory WHERE clinic_id=? AND id=?', cid(req), item.id)!);
    if (updated.stockStatus !== 'ok')
      notify(cid(req), 'low_stock', '', `تنبيه مخزون: ${item.name} أصبح ${next} ${item.unit} (حد إعادة الطلب ${item.reorder_level}).`);
    res.json({ item: updated });
  });
  app.delete('/api/inventory/:id', (req, res) => {
    const r = run('UPDATE inventory SET active=0 WHERE clinic_id=? AND id=?', cid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'الصنف غير موجود' });
    res.json({ ok: true });
  });

  // ---------- Dashboard & reports ----------
  app.get('/api/dashboard', (req, res) => {
    const clinic = clinicOf(cid(req));
    const today = todayISO();
    const month = today.slice(0, 7);
    const count = (sql: string, ...p: unknown[]) => num(one(sql, ...p)?.c);
    const { vaccines, deworms } = dueList(clinic);
    const visitsMonth = all('SELECT fee_minor FROM visits WHERE clinic_id=? AND substr(visit_date,1,7)=?', cid(req), month);
    const boardingMonth = all(
      `SELECT total_minor FROM boarding WHERE clinic_id=? AND status<>'cancelled' AND substr(check_in,1,7)=?`, cid(req), month);
    const lowStock = all('SELECT * FROM inventory WHERE clinic_id=? AND active=1', cid(req))
      .map(decorateItem).filter((i) => i.stockStatus !== 'ok');
    const inHouse = all(`SELECT * FROM boarding WHERE clinic_id=? AND status IN ('booked','checked_in')`, cid(req))
      .filter((b) => String(b.check_in) <= today && today < String(b.check_out)).length;
    const upcomingBoarding = all(`SELECT b.*, p.name AS pet_name, o.name AS owner_name FROM boarding b
      JOIN pets p ON p.id=b.pet_id AND p.clinic_id=b.clinic_id
      JOIN owners o ON o.id=b.owner_id AND o.clinic_id=b.clinic_id
      WHERE b.clinic_id=? AND b.status='booked' AND b.check_in>=? ORDER BY b.check_in LIMIT 8`, cid(req), today);
    const recentVisits = all(`SELECT v.*, p.name AS pet_name, o.name AS owner_name FROM visits v
      JOIN pets p ON p.id=v.pet_id AND p.clinic_id=v.clinic_id
      JOIN owners o ON o.id=v.owner_id AND o.clinic_id=v.clinic_id
      WHERE v.clinic_id=? ORDER BY v.visit_date DESC, v.id DESC LIMIT 8`, cid(req));
    res.json({
      clinic: pubClinic(clinic),
      totalOwners: count('SELECT COUNT(*) AS c FROM owners WHERE clinic_id=?', cid(req)),
      totalPets: count('SELECT COUNT(*) AS c FROM pets WHERE clinic_id=?', cid(req)),
      petsBySpecies: Object.fromEntries(all(
        'SELECT species, COUNT(*) AS c FROM pets WHERE clinic_id=? GROUP BY species', cid(req))
        .map((r) => [r.species, num(r.c)])),
      visitsToday: count('SELECT COUNT(*) AS c FROM visits WHERE clinic_id=? AND visit_date=?', cid(req), today),
      visitsThisMonth: visitsMonth.length,
      revenueThisMonthMinor:
        visitsMonth.reduce((s, v) => s + num(v.fee_minor), 0) +
        boardingMonth.reduce((s, b) => s + num(b.total_minor), 0),
      vaccinesOverdue: vaccines.filter((v) => v.status === 'overdue').length,
      vaccinesDue: vaccines.length,
      dewormsDue: deworms.length,
      dueVaccines: vaccines.slice(0, 10),
      dueDeworms: deworms.slice(0, 10),
      boardingInHouse: inHouse,
      boardingCapacity: num(clinic.boarding_capacity),
      boardingOccupancyPct: occupancyPct(num(clinic.boarding_capacity), inHouse),
      upcomingBoarding, recentVisits,
      lowStock: lowStock.slice(0, 10), lowStockCount: lowStock.length,
    });
  });

  const csv = (res: Response, filename: string, body: string) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(body);
  };
  app.get('/api/reports/pets.csv', (req, res) => {
    const clinic = clinicOf(cid(req));
    const rows = all('SELECT * FROM pets WHERE clinic_id=? ORDER BY name', cid(req))
      .map((p) => decoratePet(clinic, p));
    csv(res, 'baytara-pets.csv', buildCsv(
      ['الكود', 'الحيوان', 'النوع', 'السلالة', 'المالك', 'هاتف المالك', 'تاريخ الولادة', 'الوزن (كغ)', 'حساسية', 'تطعيمات متأخرة', 'موعد طرد الديدان'],
      rows.map((p) => [String(p.code), String(p.name), String(p.speciesAr), String(p.breed),
        String(p.ownerName), String(p.ownerPhone), String(p.birth_date ?? ''), num(p.weight_kg) || '',
        String(p.allergies), num(p.vaccinesOverdue), String((p.deworm as Row).nextDue)])));
  });
  app.get('/api/reports/visits.csv', (req, res) => {
    const rows = all(`SELECT v.*, p.name AS pet_name, p.code AS pet_code, o.name AS owner_name
      FROM visits v JOIN pets p ON p.id=v.pet_id AND p.clinic_id=v.clinic_id
      JOIN owners o ON o.id=v.owner_id AND o.clinic_id=v.clinic_id
      WHERE v.clinic_id=? ORDER BY v.visit_date DESC`, cid(req));
    csv(res, 'baytara-visits.csv', buildCsv(
      ['التاريخ', 'الحيوان', 'الكود', 'المالك', 'الطبيب', 'السبب', 'التقييم', 'الخطة', 'الوزن (كغ)', 'الأجرة (وحدات صغرى)'],
      rows.map((v) => [String(v.visit_date), String(v.pet_name), String(v.pet_code), String(v.owner_name),
        String(v.vet_name), String(v.reason), String(v.assessment), String(v.plan),
        num(v.weight_kg) || '', num(v.fee_minor)])));
  });
  app.get('/api/reports/vaccines-due.csv', (req, res) => {
    const { vaccines, deworms } = dueList(clinicOf(cid(req)));
    csv(res, 'baytara-vaccines-due.csv', buildCsv(
      ['الحيوان', 'الكود', 'المالك', 'الهاتف', 'النوع', 'البند', 'الحالة', 'الموعد'],
      [
        ...vaccines.map((v) => [String(v.petName), String(v.petCode), String(v.ownerName), String(v.ownerPhone),
          'تطعيم', String(v.nameAr), v.status === 'overdue' ? 'متأخر' : 'مستحق', String(v.dueDate)]),
        ...deworms.map((d) => [String(d.petName), String(d.petCode), String(d.ownerName), String(d.ownerPhone),
          'طرد ديدان', 'جرعة طرد الديدان', d.status === 'overdue' ? 'متأخر' : 'مستحق', String(d.nextDue)]),
      ]));
  });
  app.get('/api/reports/boarding.csv', (req, res) => {
    const rows = all(`SELECT b.*, p.name AS pet_name, o.name AS owner_name FROM boarding b
      JOIN pets p ON p.id=b.pet_id AND p.clinic_id=b.clinic_id
      JOIN owners o ON o.id=b.owner_id AND o.clinic_id=b.clinic_id
      WHERE b.clinic_id=? ORDER BY b.check_in DESC`, cid(req));
    csv(res, 'baytara-boarding.csv', buildCsv(
      ['الحيوان', 'المالك', 'الوصول', 'المغادرة', 'ليالٍ', 'الحجم', 'الحالة', 'الإجمالي (وحدات صغرى)'],
      rows.map((b) => [String(b.pet_name), String(b.owner_name), String(b.check_in), String(b.check_out),
        num(b.nights), String(b.size), String(b.status), num(b.total_minor)])));
  });
  app.get('/api/reports/inventory.csv', (req, res) => {
    const rows = all('SELECT * FROM inventory WHERE clinic_id=? AND active=1 ORDER BY category, name', cid(req))
      .map(decorateItem);
    csv(res, 'baytara-inventory.csv', buildCsv(
      ['الصنف', 'الفئة', 'المخزون', 'الوحدة', 'حد إعادة الطلب', 'الحالة', 'انتهاء الصلاحية', 'السعر (وحدات صغرى)'],
      rows.map((i) => [String(i.name), String(i.category), num(i.stock_qty), String(i.unit),
        num(i.reorder_level), String(i.stockStatus), String(i.expiry_date ?? ''), num(i.price_minor)])));
  });
  app.get('/api/notifications', (req, res) =>
    res.json({ notifications: all('SELECT * FROM notifications WHERE clinic_id=? ORDER BY id DESC LIMIT 100', cid(req)) }));
  app.get('/api/audit', (req, res) =>
    res.json({ audit: all('SELECT * FROM audit_log WHERE clinic_id=? ORDER BY id DESC LIMIT 100', cid(req)) }));

  // ---------- Owner portal (phone + pet code) ----------
  // Simple in-memory throttle: portal codes are identifiers, not passwords,
  // so slow down guessing. Generic errors never reveal which part was wrong.
  const portalAttempts = new Map<string, { count: number; resetAt: number }>();
  function portalAuth(req: Request, res: Response): { clinic: Row; owner: Row; pet: Row } | null {
    const slug = str(req.params.slug).toLowerCase();
    const key = `${req.ip}:${slug}`;
    const now = Date.now();
    const rec = portalAttempts.get(key);
    if (rec && rec.resetAt > now && rec.count >= 20) {
      res.status(429).json({ error: 'محاولات كثيرة — انتظر قليلًا ثم حاول مجددًا' });
      return null;
    }
    if (!rec || rec.resetAt <= now) portalAttempts.set(key, { count: 1, resetAt: now + 10 * 60000 });
    else rec.count++;
    const clinic = one('SELECT * FROM clinics WHERE slug=?', slug);
    const phone = normalizePhone(str(req.body?.phone));
    const code = str(req.body?.code).toUpperCase();
    const owner = clinic ? one('SELECT * FROM owners WHERE clinic_id=? AND phone=?', clinic.id, phone) : undefined;
    const pet = clinic && owner
      ? one('SELECT * FROM pets WHERE clinic_id=? AND owner_id=? AND code=?', clinic.id, owner.id, code)
      : undefined;
    if (!clinic || !owner || !pet) {
      res.status(401).json({ error: 'بيانات الدخول غير صحيحة — تحقق من رقم الهاتف وكود الحيوان' });
      return null;
    }
    return { clinic, owner, pet };
  }
  async function portalPayload(clinic: Row, owner: Row, pet: Row) {
    const vaccinations = all('SELECT * FROM vaccinations WHERE clinic_id=? AND pet_id=? ORDER BY given_date', clinic.id, pet.id);
    const visits = all('SELECT id, visit_date, vet_name, reason, assessment, plan FROM visits WHERE clinic_id=? AND pet_id=? ORDER BY visit_date DESC LIMIT 20', clinic.id, pet.id);
    const boarding = all('SELECT * FROM boarding WHERE clinic_id=? AND pet_id=? ORDER BY check_in DESC LIMIT 10', clinic.id, pet.id);
    const siblings = all('SELECT id, name, code, species FROM pets WHERE clinic_id=? AND owner_id=? AND id<>?', clinic.id, owner.id, pet.id);
    const qr = await QRCode.toDataURL(`/owner/${clinic.slug} ${pet.code}`, { width: 320, margin: 1 });
    return {
      clinic: pubClinic(clinic),
      owner: { id: owner.id, name: owner.name, phone: owner.phone },
      pet: decoratePet(clinic, pet),
      vaccinations, visits, boarding, siblings, qr,
      disclaimerAr: DOSAGE_DISCLAIMER_AR,
    };
  }
  app.post('/api/portal/:slug/login', async (req, res) => {
    const auth = portalAuth(req, res);
    if (!auth) return;
    res.json(await portalPayload(auth.clinic, auth.owner, auth.pet));
  });
  app.post('/api/portal/:slug/boarding', async (req, res) => {
    const auth = portalAuth(req, res);
    if (!auth) return;
    const { clinic, owner, pet } = auth;
    const checkIn = str(req.body?.checkIn); const checkOut = str(req.body?.checkOut);
    if (checkIn < todayISO()) return res.status(400).json({ error: 'تاريخ الوصول يجب أن يكون اليوم أو بعده' });
    const size = sizeFromWeight(num(pet.weight_kg, 10));
    const price = boardingPrice(checkIn, checkOut, size, ratesOf(clinic), []);
    if (!price.ok) return res.status(400).json({ error: price.message });
    const cap = boardingCapacity(num(clinic.boarding_capacity), overlapping(num(clinic.id), checkIn, checkOut).length);
    if (!cap.ok) return res.status(409).json({ error: cap.message });
    const r = run(`INSERT INTO boarding (clinic_id, pet_id, owner_id, check_in, check_out, size,
      nights, nightly_minor, total_minor, status, feeding_notes, notes)
      VALUES (?,?,?,?,?,?,?,?,?,'booked',?,?)`, clinic.id, pet.id, owner.id, checkIn, checkOut, size,
      price.nights, price.nightlyMinor, price.totalMinor, str(req.body?.feedingNotes), 'طلب من بوابة المالك');
    audit(num(clinic.id), null, 'boarding.portal_request', 'boarding', num(r.lastInsertRowid), String(pet.name));
    notify(num(clinic.id), 'boarding_portal_request', String(owner.phone),
      `طلب إقامة من البوابة: ${pet.name} من ${checkIn} إلى ${checkOut} (${moneyAr(price.totalMinor, String(clinic.currency))}).`);
    res.status(201).json({ ...(await portalPayload(clinic, owner, pet)), price });
  });

  // ---------- Static client (production) ----------
  const distClient = join(process.cwd(), 'dist-client');
  if (existsSync(distClient)) {
    app.use(express.static(distClient));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(join(distClient, 'index.html'));
    });
  }
  app.use('/api', (_req, res) => res.status(404).json({ error: 'المسار غير موجود' }));
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    res.status(500).json({ error: 'حدث خطأ داخلي' });
  });
  return app;
}
