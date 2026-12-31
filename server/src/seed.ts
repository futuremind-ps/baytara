import type { Db } from './db.js';
import { hashPassword } from './auth.js';
import {
  addDays, boardingPrice, calculateDose, dewormingStatus, normalizePhone,
  nextVaccineDue, searchKey, sizeFromWeight, todayISO, vaccineByKey,
  SPECIES_AR, type Species,
} from './domain.js';

/**
 * Fictional demo data — every clinic, person, pet, phone and amount below is
 * invented for demonstration. Idempotent: only seeds an empty database.
 * Disable with SEED_DEMO=0.
 */
export function seedDemo(db: Db): boolean {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM clinics').get() as { c: number };
  if (existing.c > 0) return false;
  const today = todayISO();
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));
  const d = (offset: number) => addDays(today, offset);

  const clinicId = Number(run(`INSERT INTO clinics (name, slug, city, currency, phone, address,
    boarding_capacity, boarding_small_minor, boarding_medium_minor, boarding_large_minor,
    vaccine_reminder_days, deworm_interval_days) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    'عيادة الرفق البيطرية', 'rifq', 'رام الله', 'ILS', normalizePhone('0599000000'),
    'شارع الإرسال، رام الله (عنوان خيالي)', 8, 4000, 6000, 8000, 30, 90).lastInsertRowid);
  run('INSERT INTO users (clinic_id, name, email, password_hash) VALUES (?,?,?,?)',
    clinicId, 'د. ليلى الرفق', 'demo@baytara.app', hashPassword('demo1234'));

  // [name, phone]
  const ownerDefs: [string, string][] = [
    ['أحمد الخطيب', '0599111001'],
    ['سارة النجار', '0599111002'],
    ['يوسف عودة', '0599111003'],
    ['مريم زيدان', '0599111004'],
    ['خالد منصور', '0599111005'],
    ['نور الدين حسن', '0599111006'],
    ['ريم الشامي', '0599111007'],
  ];
  const ownerIds = ownerDefs.map(([name, phone]) => Number(run(
    'INSERT INTO owners (clinic_id, name, phone, search_key) VALUES (?,?,?,?)',
    clinicId, name, normalizePhone(phone), searchKey(name, normalizePhone(phone))).lastInsertRowid));

  // [ownerIdx, name, code, species, breed, sex, birthOffsetDays, weightKg, allergies, neutered]
  const petDefs: [number, string, string, Species, string, string, number, number, string, number][] = [
    [0, 'لولو', 'BT-DEMO01', 'dog', 'بودل', 'أنثى', -1095, 8, 'حساسية من الدجاج', 1],
    [1, 'مشمش', 'BT-DEMO02', 'cat', 'بلدي', 'ذكر', -70, 1.1, '', 0],
    [2, 'روكي', 'BT-DEMO03', 'dog', 'راعي ألماني', 'ذكر', -1825, 32, '', 0],
    [3, 'لونا', 'BT-DEMO04', 'cat', 'شيرازي', 'أنثى', -730, 4.2, 'حساسية من السمك', 1],
    [4, 'بوبي', 'BT-DEMO05', 'dog', 'لابرادور', 'ذكر', -63, 3.4, '', 0],
    [5, 'سيمبا', 'BT-DEMO06', 'cat', 'بلدي', 'ذكر', -4380, 5.1, '', 1],
    [6, 'أرنوب', 'BT-DEMO07', 'rabbit', 'هولندي', 'أنثى', -540, 2.0, '', 0],
    [0, 'ماكس', 'BT-DEMO08', 'dog', 'هاسكي', 'ذكر', -365, 18, '', 0],
  ];
  const petIds = petDefs.map(([oi, name, code, species, breed, sex, birthOff, weight, allergies, neutered]) =>
    Number(run(`INSERT INTO pets (clinic_id, owner_id, name, code, species, breed, sex,
      birth_date, weight_kg, allergies, neutered, search_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      clinicId, ownerIds[oi], name, code, species, breed, sex, d(birthOff), weight, allergies, neutered,
      searchKey(name, code, breed, SPECIES_AR[species], ownerDefs[oi][0])).lastInsertRowid));
  const birthOf = (pi: number) => d(petDefs[pi][6]);

  // Vaccinations: [petIdx, vaccineKey, givenOffsetDays] — mixed done/due/overdue.
  const vaccDefs: [number, string, number][] = [
    [0, 'dhpp', -1039], [0, 'dhpp', -1011], [0, 'dhpp', -983], [0, 'dhpp', -200],
    [0, 'rabies', -1011], [0, 'rabies', -200],
    [0, 'leptospirosis', -400], [0, 'leptospirosis', -372], // annual booster now overdue
    [1, 'fvrcp', -14], // kitten series: next at 12 weeks (due soon)
    [2, 'dhpp', -1769], [2, 'dhpp', -1741], [2, 'dhpp', -1713], [2, 'dhpp', -800],
    [2, 'rabies', -1741], [2, 'rabies', -1200], // rabies booster overdue
    [3, 'fvrcp', -674], [3, 'fvrcp', -646], [3, 'fvrcp', -618], [3, 'fvrcp', -60],
    [3, 'rabies', -646], [3, 'rabies', -60],
    [3, 'felv', -674], [3, 'felv', -646], [3, 'felv', -20],
    [4, 'dhpp', -7], // puppy series started
    [5, 'fvrcp', -4324], [5, 'fvrcp', -4296], [5, 'fvrcp', -4268], [5, 'fvrcp', -1500], // overdue
    [5, 'rabies', -4296], [5, 'rabies', -1500], // overdue
    [7, 'dhpp', -309], [7, 'dhpp', -281], [7, 'dhpp', -253],
    [7, 'rabies', -281], // first booster due in ~2.5 months
  ];
  const doseCount = new Map<string, number>();
  for (const [pi, key, off] of vaccDefs) {
    const def = vaccineByKey(key)!;
    const ck = `${pi}:${key}`;
    const n = (doseCount.get(ck) ?? 0) + 1;
    doseCount.set(ck, n);
    run(`INSERT INTO vaccinations (clinic_id, pet_id, vaccine_key, vaccine_name, given_date,
      next_due_date, batch, price_minor) VALUES (?,?,?,?,?,?,?,?)`,
      clinicId, petIds[pi], key, def.nameAr, d(off),
      nextVaccineDue(def, birthOf(pi), d(off), n), `DEMO-${pi}${n}`, 6000);
  }

  // Deworming: [petIdx, givenOffsetDays, product]
  const dewormDefs: [number, number, string][] = [
    [0, -100, 'أقراص طرد ديدان (تجريبي)'], // overdue (quarterly)
    [1, -10, 'معجون للصغار (تجريبي)'], // kitten q2w: due soon
    [2, -20, 'أقراص طرد ديدان (تجريبي)'],
    [3, -95, 'قطرة موضعية (تجريبي)'], // overdue
    [4, -7, 'معجون للصغار (تجريبي)'],
    [5, -40, 'أقراص طرد ديدان (تجريبي)'],
    [7, -15, 'أقراص طرد ديدان (تجريبي)'],
  ];
  for (const [pi, off, product] of dewormDefs) {
    const st = dewormingStatus(birthOf(pi), d(off), d(off), 90);
    run('INSERT INTO dewormings (clinic_id, pet_id, given_date, next_due_date, product) VALUES (?,?,?,?,?)',
      clinicId, petIds[pi], d(off), st.nextDue, product);
  }

  // Visits (SOAP-lite) + prescriptions priced via the dosage engine.
  // [petIdx, offset, reason, subjective, objective, assessment, plan, weight, temp, feeMinor]
  const visitDefs: [number, number, string, string, string, string, string, number, number, number][] = [
    [0, -12, 'حكة جلدية', 'يحكّ أذنيه وجسمه منذ أسبوع', 'احمرار خفيف في الأذن اليمنى، حرارة طبيعية',
      'التهاب أذن خارجي خفيف — يُشتبه بحساسية غذائية', 'تنظيف أذن، حمية بدون دجاج، مراجعة بعد أسبوعين', 8.1, 38.6, 8000],
    [2, -5, 'عرج في الرجل الخلفية', 'يعرج بعد اللعب منذ يومين', 'ألم عند ثني الركبة اليسرى، بدون كسر ظاهر',
      'شدّ عضلي/رباطي محتمل', 'راحة أسبوع، مضاد التهاب، إعادة تقييم إن استمر العرج', 32.4, 38.9, 10000],
    [3, -3, 'فحص دوري', 'لا شكاوى', 'وزن مستقر، أسنان نظيفة، قلب ورئة سليمان',
      'سليمة سريريًا', 'استمرار الغذاء الحالي، فحص سنوي', 4.2, 38.4, 6000],
    [5, -1, 'خمول وفقدان شهية', 'يأكل أقل منذ 3 أيام، ينام كثيرًا', 'جفاف خفيف، كلى صغيرة عند الجس',
      'يُشتبه بقصور كلوي مزمن (عمر متقدم)', 'تحاليل دم وبول، سوائل تحت الجلد، حمية كلوية', 4.8, 38.2, 12000],
    [7, -20, 'إسهال', 'براز لين ليومين بعد تغيير الطعام', 'نشيط، بدون جفاف',
      'اضطراب هضمي غذائي', 'حمية لطيفة 3 أيام، بروبيوتيك', 17.6, 38.7, 7000],
  ];
  const visitIds = visitDefs.map(([pi, off, reason, s, o, a, plan, weight, temp, fee]) =>
    Number(run(`INSERT INTO visits (clinic_id, pet_id, owner_id, visit_date, vet_name, reason,
      subjective, objective, assessment, plan, weight_kg, temp_c, fee_minor)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      clinicId, petIds[pi], ownerIds[petDefs[pi][0]], d(off), 'د. ليلى الرفق',
      reason, s, o, a, plan, weight, temp, fee).lastInsertRowid));

  // [visitIdx, drugKey, mgPerKg (undefined = mid-range), durationDays, priceMinor, instructions]
  const rxDefs: [number, string, number | undefined, number, number, string][] = [
    [0, 'cephalexin', 25, 10, 4500, 'مع الطعام'],
    [1, 'carprofen', 2.2, 5, 6000, 'مع الطعام، أوقف وراجع عند قيء أو خمول'],
    [3, 'famotidine', 0.5, 14, 2000, 'قبل الأكل بنصف ساعة'],
    [4, 'metronidazole', 12.5, 5, 3500, 'مع الطعام'],
  ];
  for (const [vi, drugKey, mgPerKg, days, price, instructions] of rxDefs) {
    const pi = visitDefs[vi][0];
    const dose = calculateDose(drugKey, petDefs[pi][3], visitDefs[vi][7], mgPerKg);
    if (!dose.ok) continue; // seed must never contain a blocked prescription
    run(`INSERT INTO prescriptions (clinic_id, visit_id, pet_id, drug_key, drug_name, dose_mg,
      mg_per_kg, frequency, duration_days, route, instructions, price_minor, vet_verified)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)`,
      clinicId, visitIds[vi], petIds[pi], dose.drug.key, dose.drug.nameAr, dose.doseMg,
      dose.chosenMgPerKg, dose.drug.frequencyAr, days, dose.drug.routeAr, instructions, price);
  }

  // Boarding: current guest, upcoming bookings, one past stay.
  const rates = { smallMinor: 4000, mediumMinor: 6000, largeMinor: 8000 };
  // [petIdx, inOffset, outOffset, status, feedingNotes]
  const boardingDefs: [number, number, number, string, string][] = [
    [7, -1, 3, 'checked_in', 'وجبتان يوميًا، يحب المشي الصباحي'],
    [0, 5, 8, 'booked', 'طعام بدون دجاج (حساسية)'],
    [2, 2, 4, 'booked', 'وجبة كبيرة مساءً'],
    [3, -14, -11, 'checked_out', 'طعام رطب فقط'],
  ];
  for (const [pi, inOff, outOff, status, feeding] of boardingDefs) {
    const size = sizeFromWeight(petDefs[pi][7]);
    const price = boardingPrice(d(inOff), d(outOff), size, rates, []);
    if (!price.ok) continue;
    run(`INSERT INTO boarding (clinic_id, pet_id, owner_id, check_in, check_out, size, nights,
      nightly_minor, total_minor, status, feeding_notes) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      clinicId, petIds[pi], ownerIds[petDefs[pi][0]], d(inOff), d(outOff), size,
      price.nights, price.nightlyMinor, price.totalMinor, status, feeding);
  }

  // Inventory-lite: meds/food/supplies with low & out-of-stock examples.
  // [name, category, unit, stock, reorder, priceMinor, expiryOffsetDays|null]
  const invDefs: [string, string, string, number, number, number, number | null][] = [
    ['أموكسيسيلين-كلافولانيك 250ملغ', 'med', 'حبة', 120, 30, 150, 400],
    ['ميلوكسيكام 1.5ملغ/مل', 'med', 'عبوة', 3, 5, 4500, 180], // low
    ['سيفالكسين 500ملغ', 'med', 'حبة', 80, 30, 200, 500],
    ['لقاح خماسي DHPP', 'med', 'جرعة', 14, 10, 6000, 25], // expiring soon
    ['لقاح سعار', 'med', 'جرعة', 20, 10, 5000, 300],
    ['أقراص طرد ديدان', 'med', 'حبة', 45, 20, 1200, 600],
    ['طعام قطط جاف 2كغ', 'food', 'كيس', 4, 6, 9000, 200], // low
    ['طعام كلاب جاف 10كغ', 'food', 'كيس', 9, 4, 22000, 250],
    ['طعام علاجي كلوي (قطط)', 'food', 'علبة', 0, 8, 1800, 150], // out
    ['محاقن 2مل', 'supply', 'حبة', 200, 50, 50, null],
    ['شامبو طبي', 'supply', 'عبوة', 7, 5, 3500, 700],
  ];
  for (const [name, category, unit, stock, reorder, price, expOff] of invDefs)
    run(`INSERT INTO inventory (clinic_id, name, category, unit, stock_qty, reorder_level,
      price_minor, expiry_date, search_key) VALUES (?,?,?,?,?,?,?,?,?)`,
      clinicId, name, category, unit, stock, reorder, price,
      expOff === null ? null : d(expOff), searchKey(name, category));

  run(`INSERT INTO notifications (clinic_id, channel, recipient, template, body, status) VALUES (?,?,?,?,?,?)`,
    clinicId, 'log', normalizePhone('0599111003'), 'vaccine_due',
    'مرحبًا يوسف عودة، تطعيم السعار لروكي متأخر — احجز موعدًا في عيادة الرفق البيطرية. (بيانات تجريبية خيالية)', 'logged');
  run('INSERT INTO audit_log (clinic_id, action, entity, detail) VALUES (?,?,?,?)',
    clinicId, 'seed.demo', 'clinic', 'بيانات تجريبية خيالية بالكامل');
  return true;
}
