import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, ageLabelAr, boardingCapacity, boardingPrice, buildCsv, calculateDose,
  datesOverlap, dewormIntervalDays, dewormingStatus, drugByKey, expiryStatus,
  FORMULARY, isValidSlug, lifeStage, nextVaccineDue, normalizeArabic,
  normalizePhone, petCode, sizeFromWeight, stockStatus, treatmentCost,
  vaccineByKey, vaccineSchedule, vaccinesForSpecies,
} from '../src/domain.js';

const TODAY = '2026-06-15';

// ---------- Dosage calculator ----------
test('dosage: mid-range dose by weight', () => {
  const r = calculateDose('amoxicillin-clavulanate', 'dog', 10);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.lowMg, 125);
    assert.equal(r.highMg, 250);
    assert.equal(r.chosenMgPerKg, 18.75);
    assert.equal(r.doseMg, 187.5);
    assert.equal(r.capped, false);
    assert.match(r.disclaimerAr, /غير شامل/);
  }
});
test('dosage: explicit mg/kg within range', () => {
  const r = calculateDose('cephalexin', 'cat', 4, 25);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.doseMg, 100);
});
test('dosage: per-dose cap applies and is flagged', () => {
  const r = calculateDose('enrofloxacin', 'cat', 12, 5); // 60mg raw, cap 50mg
  assert.equal(r.ok, true);
  if (r.ok) { assert.equal(r.doseMg, 50); assert.equal(r.capped, true); assert.ok(r.warnings.length >= 2); }
});
test('dosage: paracetamol is hard-blocked for cats', () => {
  const r = calculateDose('paracetamol', 'cat', 4);
  assert.equal(r.ok, false);
  if (!r.ok) { assert.equal(r.reason, 'contraindicated'); assert.match(r.message, /ممنوع/); }
});
test('dosage: carprofen is hard-blocked for cats, fine for dogs', () => {
  assert.equal(calculateDose('carprofen', 'cat', 4).ok, false);
  assert.equal(calculateDose('carprofen', 'dog', 20, 2.2).ok, true);
});
test('dosage: species without data returns no_data, not a guess', () => {
  const r = calculateDose('meloxicam', 'rabbit', 2);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.reason, 'no_data');
});
test('dosage: out-of-range request refused, not clamped', () => {
  const r = calculateDose('meloxicam', 'dog', 10, 1);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.reason, 'out_of_range');
});
test('dosage: invalid weight and unknown drug', () => {
  assert.equal(calculateDose('meloxicam', 'dog', 0).ok, false);
  assert.equal(calculateDose('meloxicam', 'dog', -3).ok, false);
  const r = calculateDose('not-a-drug', 'dog', 10);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.reason, 'unknown_drug');
});
test('formulary: every drug has cautions and at least one dosing species or block', () => {
  assert.ok(FORMULARY.length >= 12);
  for (const d of FORMULARY) {
    assert.ok(d.cautionsAr.length > 5, d.key);
    assert.ok(Object.keys(d.dosing).length >= 1, d.key);
    for (const range of Object.values(d.dosing)) {
      assert.ok(range!.minMgPerKg <= range!.maxMgPerKg, d.key);
      assert.ok(range!.maxTotalMg > 0, d.key);
    }
  }
  assert.ok(drugByKey('paracetamol')!.contraindicated.includes('cat'));
});

// ---------- Vaccination schedule ----------
test('vaccines: core sets differ by species', () => {
  const dog = vaccinesForSpecies('dog').map((v) => v.key);
  const cat = vaccinesForSpecies('cat').map((v) => v.key);
  assert.ok(dog.includes('dhpp') && dog.includes('rabies') && !dog.includes('fvrcp'));
  assert.ok(cat.includes('fvrcp') && cat.includes('rabies') && !cat.includes('dhpp'));
  assert.equal(vaccinesForSpecies('rabbit').length, 0);
});
test('schedule: puppy mid-series next dose at 12 weeks', () => {
  const birth = addDays(TODAY, -70); // 10 weeks
  const s = vaccineSchedule('dog', birth, [{ vaccineKey: 'dhpp', givenDate: addDays(birth, 56) }], TODAY);
  const dhpp = s.find((x) => x.key === 'dhpp')!;
  assert.equal(dhpp.dosesGiven, 1);
  assert.equal(dhpp.dueDate, addDays(birth, 84));
  assert.equal(dhpp.status, 'due'); // 14 days away, within 30d reminder
});
test('schedule: unvaccinated adult is overdue for core vaccines', () => {
  const s = vaccineSchedule('cat', '2023-01-01', [], TODAY);
  assert.equal(s.find((x) => x.key === 'fvrcp')!.status, 'overdue');
  assert.equal(s.find((x) => x.key === 'rabies')!.status, 'overdue');
});
test('schedule: after series, first booster at +12 months', () => {
  const birth = '2024-01-01';
  const history = [56, 84, 112].map((d) => ({ vaccineKey: 'dhpp', givenDate: addDays(birth, d) }));
  const s = vaccineSchedule('dog', birth, history, '2024-06-01');
  const dhpp = s.find((x) => x.key === 'dhpp')!;
  assert.equal(dhpp.dueDate, addDays(birth, 112).replace('2024-04-22', '2025-04-22'));
  assert.equal(dhpp.status, 'upcoming');
});
test('schedule: adult booster interval is 36 months for core', () => {
  const def = vaccineByKey('rabies')!;
  assert.equal(nextVaccineDue(def, '2020-01-01', '2020-04-01', 1), '2021-04-01');
  assert.equal(nextVaccineDue(def, '2020-01-01', '2021-04-01', 2), '2024-04-01');
});
test('schedule: leptospirosis stays annual', () => {
  const def = vaccineByKey('leptospirosis')!;
  assert.equal(nextVaccineDue(def, '2024-01-01', '2025-06-01', 3), '2026-06-01');
});

// ---------- Deworming ----------
test('deworming: interval by age', () => {
  assert.equal(dewormIntervalDays(addDays(TODAY, -56), TODAY), 14); // 8 weeks
  assert.equal(dewormIntervalDays(addDays(TODAY, -140), TODAY), 30); // 20 weeks
  assert.equal(dewormIntervalDays('2022-01-01', TODAY), 90);
  assert.equal(dewormIntervalDays('2022-01-01', TODAY, 60), 60);
});
test('deworming: overdue computation', () => {
  const st = dewormingStatus('2022-01-01', addDays(TODAY, -100), TODAY);
  assert.equal(st.status, 'overdue');
  assert.equal(st.daysUntilDue, -10);
  const ok = dewormingStatus('2022-01-01', addDays(TODAY, -10), TODAY);
  assert.equal(ok.status, 'upcoming');
});

// ---------- Boarding ----------
test('boarding: price by size, nights and extras', () => {
  const rates = { smallMinor: 4000, mediumMinor: 6000, largeMinor: 8000 };
  const r = boardingPrice('2026-07-01', '2026-07-04', 'medium', rates,
    [{ name: 'حمّام', priceMinor: 3000, qty: 1 }, { name: 'مشي إضافي', priceMinor: 1000, qty: 2 }]);
  assert.equal(r.ok, true);
  if (r.ok) { assert.equal(r.nights, 3); assert.equal(r.extrasMinor, 5000); assert.equal(r.totalMinor, 23000); }
});
test('boarding: invalid ranges rejected', () => {
  const rates = { smallMinor: 4000, mediumMinor: 6000, largeMinor: 8000 };
  assert.equal(boardingPrice('2026-07-04', '2026-07-04', 'small', rates).ok, false);
  assert.equal(boardingPrice('2026-07-04', '2026-07-01', 'small', rates).ok, false);
  assert.equal(boardingPrice('x', '2026-07-01', 'small', rates).ok, false);
});
test('boarding: size from weight + capacity + overlap (half-open)', () => {
  assert.equal(sizeFromWeight(8), 'small');
  assert.equal(sizeFromWeight(10), 'small');
  assert.equal(sizeFromWeight(18), 'medium');
  assert.equal(sizeFromWeight(32), 'large');
  assert.equal(boardingCapacity(8, 7).ok, true);
  assert.equal(boardingCapacity(8, 8).ok, false);
  assert.equal(datesOverlap('2026-07-01', '2026-07-04', '2026-07-04', '2026-07-06'), false);
  assert.equal(datesOverlap('2026-07-01', '2026-07-04', '2026-07-03', '2026-07-06'), true);
});

// ---------- Costing / inventory / misc ----------
test('treatment cost: lines, discount, integer minor units', () => {
  const c = treatmentCost([
    { name: 'كشف', qty: 1, unitPriceMinor: 8000 },
    { name: 'دواء', qty: 2, unitPriceMinor: 2250 },
  ], 10);
  assert.equal(c.subtotalMinor, 12500);
  assert.equal(c.discountMinor, 1250);
  assert.equal(c.totalMinor, 11250);
});
test('inventory: stock and expiry status', () => {
  assert.equal(stockStatus(0, 5), 'out');
  assert.equal(stockStatus(5, 5), 'low');
  assert.equal(stockStatus(6, 5), 'ok');
  assert.equal(expiryStatus(addDays(TODAY, -1), TODAY), 'expired');
  assert.equal(expiryStatus(addDays(TODAY, 20), TODAY), 'soon');
  assert.equal(expiryStatus(addDays(TODAY, 90), TODAY), 'ok');
  assert.equal(expiryStatus(null, TODAY), 'none');
});
test('age label and life stage', () => {
  assert.match(ageLabelAr(addDays(TODAY, -70), TODAY), /أسابيع/);
  assert.equal(lifeStage('dog', addDays(TODAY, -200), TODAY), 'young');
  assert.equal(lifeStage('dog', '2020-01-01', TODAY), 'adult');
  assert.equal(lifeStage('cat', '2013-01-01', TODAY), 'senior');
  assert.equal(lifeStage('cat', null, TODAY), 'unknown');
});
test('arabic normalization, phone, slug, pet code', () => {
  assert.equal(normalizeArabic('أحمد الخطيب'), 'احمد الخطيب');
  assert.equal(normalizeArabic('٠٥٩٩'), '0599');
  assert.equal(normalizePhone('0599111001'), '970599111001');
  assert.equal(normalizePhone('+970 599-111-001'), '970599111001');
  assert.equal(isValidSlug('rifq'), true);
  assert.equal(isValidSlug('Rifq Clinic'), false);
  assert.match(petCode(42), /^BT-[A-Z0-9]{6}$/);
});
test('csv: BOM, quoting, CRLF', () => {
  const csv = buildCsv(['الاسم', 'ملاحظة'], [['لولو', 'قال "مرحبًا", ثم نام']]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"قال ""مرحبًا"", ثم نام"'));
  assert.ok(csv.endsWith('\r\n'));
});
