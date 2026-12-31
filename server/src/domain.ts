// Baytara domain engine — pure, dependency-free. All money is integer minor units.
// Dates are ISO calendar dates (YYYY-MM-DD) handled in UTC to avoid TZ drift.
//
// ⚠️ CLINICAL SAFETY: the formulary below is a small, curated reference aid.
// It is NOT exhaustive and does NOT replace clinical judgment. The attending
// veterinarian must verify every dose, indication and contraindication against
// a current authoritative formulary and the individual patient before use.

export const DOSAGE_DISCLAIMER_AR =
  'تنبيه سلامة: هذه الحاسبة مرجع مختصر وغير شامل (curated / non-exhaustive). يجب على الطبيب البيطري المعالج التحقق من كل جرعة وموانع الاستعمال من مرجع دوائي حديث ووفق حالة الحيوان قبل الإعطاء — ليست بديلًا عن الحكم السريري.';
export const DOSAGE_DISCLAIMER_EN =
  'Safety: this calculator is a small curated, non-exhaustive reference aid. The attending veterinarian must verify every dose and contraindication against a current authoritative formulary and the individual patient. It is not a substitute for clinical judgment.';

export const todayISO = (d = new Date()): string => d.toISOString().slice(0, 10);
const parse = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
export const isDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s));
export function addDays(iso: string, days: number): string {
  return new Date(parse(iso) + days * 86400000).toISOString().slice(0, 10);
}
export const diffDays = (from: string, to: string): number =>
  Math.round((parse(to) - parse(from)) / 86400000);
/** Add months, clamping to month end (Jan 31 + 1mo = Feb 28/29). */
export function addMonthsClamped(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = (m - 1) + months;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// ---------- Arabic text & phone ----------
export function normalizeArabic(input: string): string {
  return (input || '')
    .replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[ً-ٰٟ]/g, '') // diacritics
    .replace(/ـ/g, '') // tatweel
    .replace(/[إأآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
export const searchKey = (...parts: (string | null | undefined)[]): string =>
  normalizeArabic(parts.filter(Boolean).join(' '));
export function normalizePhone(input: string): string {
  let p = normalizeArabic(input || '').replace(/[\s\-()]/g, '');
  if (p.startsWith('+')) p = p.slice(1);
  if (p.startsWith('00')) p = p.slice(2);
  if (/^0\d{8,9}$/.test(p)) p = `970${p.slice(1)}`; // local PS mobile -> intl
  return p;
}
export const isValidPhone = (input: string): boolean => /^\d{9,15}$/.test(normalizePhone(input));
export const isValidSlug = (s: string): boolean => /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(s);
export function petCode(seed: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let n = Math.abs(seed) + 7919; let out = '';
  for (let i = 0; i < 6; i++) { out += chars[n % chars.length]; n = Math.floor(n / chars.length) + 31 * (i + 1); }
  return `BT-${out}`;
}

// ---------- Species, age, life stage ----------
export type Species = 'dog' | 'cat' | 'rabbit' | 'bird' | 'other';
export const SPECIES: Species[] = ['dog', 'cat', 'rabbit', 'bird', 'other'];
export const SPECIES_AR: Record<Species, string> = {
  dog: 'كلب', cat: 'قط', rabbit: 'أرنب', bird: 'طائر', other: 'أخرى',
};
export const isSpecies = (s: unknown): s is Species =>
  typeof s === 'string' && (SPECIES as string[]).includes(s);

export const ageWeeks = (birthDate: string, today: string): number =>
  Math.max(0, Math.floor(diffDays(birthDate, today) / 7));
export function ageLabelAr(birthDate: string | null, today: string): string {
  if (!birthDate || !isDate(birthDate)) return 'العمر غير معروف';
  const days = Math.max(0, diffDays(birthDate, today));
  if (days < 14) return `${days} يوم`;
  if (days < 112) return `${Math.floor(days / 7)} أسابيع`;
  if (days < 730) return `${Math.floor(days / 30.44)} شهر`;
  const years = Math.floor(days / 365.25);
  const months = Math.floor((days - years * 365.25) / 30.44);
  return months > 0 ? `${years} سنة و${months} شهر` : `${years} سنة`;
}
export type LifeStage = 'young' | 'adult' | 'senior' | 'unknown';
export function lifeStage(species: Species, birthDate: string | null, today: string): LifeStage {
  if (!birthDate || !isDate(birthDate)) return 'unknown';
  const years = diffDays(birthDate, today) / 365.25;
  if (years < 1) return 'young';
  const seniorAt = species === 'dog' ? 8 : species === 'cat' ? 11 : 6;
  return years >= seniorAt ? 'senior' : 'adult';
}

// ---------- Formulary & weight-based dosage ----------
// Small curated set of commonly used small-animal drugs. Ranges are the
// commonly cited label/reference ranges for dogs/cats; maxTotalMg is a hard
// per-dose cap applied after the mg/kg multiplication. Species listed in
// `contraindicated` are hard-blocked by calculateDose (never just warned).
export interface DoseRange { minMgPerKg: number; maxMgPerKg: number; maxTotalMg: number }
export interface Drug {
  key: string; nameAr: string; nameEn: string; categoryAr: string;
  routeAr: string; frequencyAr: string;
  dosing: Partial<Record<Species, DoseRange>>;
  contraindicated: Species[];
  cautionsAr: string;
}
export const FORMULARY: Drug[] = [
  {
    key: 'amoxicillin-clavulanate', nameAr: 'أموكسيسيلين + كلافولانيك', nameEn: 'Amoxicillin-clavulanate',
    categoryAr: 'مضاد حيوي', routeAr: 'فموي', frequencyAr: 'مرتين يوميًا',
    dosing: { dog: { minMgPerKg: 12.5, maxMgPerKg: 25, maxTotalMg: 875 }, cat: { minMgPerKg: 12.5, maxMgPerKg: 25, maxTotalMg: 250 } },
    contraindicated: [], cautionsAr: 'حساسية البنسلين؛ اضبط الجرعة في القصور الكلوي الشديد.',
  },
  {
    key: 'cephalexin', nameAr: 'سيفالكسين', nameEn: 'Cephalexin',
    categoryAr: 'مضاد حيوي', routeAr: 'فموي', frequencyAr: 'مرتين يوميًا',
    dosing: { dog: { minMgPerKg: 22, maxMgPerKg: 30, maxTotalMg: 1500 }, cat: { minMgPerKg: 22, maxMgPerKg: 30, maxTotalMg: 500 } },
    contraindicated: [], cautionsAr: 'حساسية السيفالوسبورينات؛ قد يسبب اضطرابًا هضميًا.',
  },
  {
    key: 'enrofloxacin', nameAr: 'إنروفلوكساسين', nameEn: 'Enrofloxacin',
    categoryAr: 'مضاد حيوي', routeAr: 'فموي', frequencyAr: 'مرة يوميًا',
    dosing: { dog: { minMgPerKg: 5, maxMgPerKg: 20, maxTotalMg: 680 }, cat: { minMgPerKg: 2.5, maxMgPerKg: 5, maxTotalMg: 50 } },
    contraindicated: [], cautionsAr: 'القطط: لا تتجاوز 5 ملغ/كغ (خطر على الشبكية). تجنّب في الحيوانات النامية إلا للضرورة.',
  },
  {
    key: 'metronidazole', nameAr: 'ميترونيدازول', nameEn: 'Metronidazole',
    categoryAr: 'مضاد حيوي / مضاد طفيليات', routeAr: 'فموي', frequencyAr: 'مرتين يوميًا',
    dosing: { dog: { minMgPerKg: 10, maxMgPerKg: 15, maxTotalMg: 750 }, cat: { minMgPerKg: 10, maxMgPerKg: 15, maxTotalMg: 250 } },
    contraindicated: [], cautionsAr: 'الجرعات العالية/المطوّلة: سمّية عصبية. حذر في أمراض الكبد والحمل.',
  },
  {
    key: 'meloxicam', nameAr: 'ميلوكسيكام', nameEn: 'Meloxicam',
    categoryAr: 'مضاد التهاب غير ستيرويدي', routeAr: 'فموي / حقن', frequencyAr: 'مرة يوميًا',
    dosing: { dog: { minMgPerKg: 0.1, maxMgPerKg: 0.2, maxTotalMg: 10 }, cat: { minMgPerKg: 0.05, maxMgPerKg: 0.1, maxTotalMg: 2 } },
    contraindicated: [], cautionsAr: 'القطط: استخدام قصير الأمد فقط وبأقل جرعة فعالة. ممنوع مع الجفاف/القصور الكلوي أو مع NSAID/ستيرويد آخر.',
  },
  {
    key: 'carprofen', nameAr: 'كاربروفين', nameEn: 'Carprofen',
    categoryAr: 'مضاد التهاب غير ستيرويدي', routeAr: 'فموي', frequencyAr: 'مرة–مرتين يوميًا',
    dosing: { dog: { minMgPerKg: 2.2, maxMgPerKg: 4.4, maxTotalMg: 200 } },
    contraindicated: ['cat'], cautionsAr: 'غير معتمد للقطط. راقب الكبد والجهاز الهضمي؛ لا يُجمع مع NSAID أو ستيرويد.',
  },
  {
    key: 'paracetamol', nameAr: 'باراسيتامول (أسيتامينوفين)', nameEn: 'Paracetamol / Acetaminophen',
    categoryAr: 'مسكّن / خافض حرارة', routeAr: 'فموي', frequencyAr: 'مرتين يوميًا (كلاب فقط)',
    dosing: { dog: { minMgPerKg: 10, maxMgPerKg: 15, maxTotalMg: 1000 } },
    contraindicated: ['cat'], cautionsAr: '⚠️ سامّ للقطط حتى بجرعات صغيرة — ممنوع منعًا باتًا. حذر كبدي في الكلاب.',
  },
  {
    key: 'prednisolone', nameAr: 'بريدنيزولون', nameEn: 'Prednisolone',
    categoryAr: 'كورتيكوستيرويد', routeAr: 'فموي', frequencyAr: 'مرة–مرتين يوميًا ثم تخفيض تدريجي',
    dosing: { dog: { minMgPerKg: 0.5, maxMgPerKg: 1, maxTotalMg: 60 }, cat: { minMgPerKg: 0.5, maxMgPerKg: 1, maxTotalMg: 20 } },
    contraindicated: [], cautionsAr: 'حذر: السكري، العدوى غير المسيطر عليها، القرحة. لا توقف فجأة بعد استخدام مطوّل.',
  },
  {
    key: 'gabapentin', nameAr: 'غابابنتين', nameEn: 'Gabapentin',
    categoryAr: 'مسكّن ألم عصبي / مهدّئ خفيف', routeAr: 'فموي', frequencyAr: 'مرتين–ثلاث مرات يوميًا',
    dosing: { dog: { minMgPerKg: 5, maxMgPerKg: 10, maxTotalMg: 600 }, cat: { minMgPerKg: 5, maxMgPerKg: 10, maxTotalMg: 200 } },
    contraindicated: [], cautionsAr: 'يسبب نعاسًا وترنّحًا؛ اضبط في القصور الكلوي؛ خفّض تدريجيًا.',
  },
  {
    key: 'tramadol', nameAr: 'ترامادول', nameEn: 'Tramadol',
    categoryAr: 'مسكّن أفيوني', routeAr: 'فموي', frequencyAr: 'مرتين–ثلاث مرات يوميًا',
    dosing: { dog: { minMgPerKg: 2, maxMgPerKg: 5, maxTotalMg: 400 }, cat: { minMgPerKg: 1, maxMgPerKg: 2, maxTotalMg: 50 } },
    contraindicated: [], cautionsAr: 'حذر مع أدوية السيروتونين والصرع؛ مادة خاضعة للرقابة في بعض البلدان.',
  },
  {
    key: 'furosemide', nameAr: 'فوروسيميد', nameEn: 'Furosemide',
    categoryAr: 'مدرّ بول', routeAr: 'فموي / حقن', frequencyAr: 'مرة–مرتين يوميًا',
    dosing: { dog: { minMgPerKg: 1, maxMgPerKg: 2, maxTotalMg: 80 }, cat: { minMgPerKg: 1, maxMgPerKg: 2, maxTotalMg: 20 } },
    contraindicated: [], cautionsAr: 'راقب الترطيب والشوارد (البوتاسيوم) ووظائف الكلى.',
  },
  {
    key: 'famotidine', nameAr: 'فاموتيدين', nameEn: 'Famotidine',
    categoryAr: 'مضاد حموضة', routeAr: 'فموي', frequencyAr: 'مرة–مرتين يوميًا',
    dosing: { dog: { minMgPerKg: 0.5, maxMgPerKg: 1, maxTotalMg: 40 }, cat: { minMgPerKg: 0.5, maxMgPerKg: 1, maxTotalMg: 10 } },
    contraindicated: [], cautionsAr: 'اضبط في القصور الكلوي.',
  },
  {
    key: 'maropitant', nameAr: 'ماروبيتانت', nameEn: 'Maropitant',
    categoryAr: 'مضاد قيء', routeAr: 'حقن تحت الجلد / فموي', frequencyAr: 'مرة يوميًا',
    dosing: { dog: { minMgPerKg: 1, maxMgPerKg: 2, maxTotalMg: 80 }, cat: { minMgPerKg: 1, maxMgPerKg: 1, maxTotalMg: 10 } },
    contraindicated: [], cautionsAr: 'حذر في أمراض الكبد؛ ألم عند الحقن تحت الجلد.',
  },
  {
    key: 'diphenhydramine', nameAr: 'ديفينهيدرامين', nameEn: 'Diphenhydramine',
    categoryAr: 'مضاد هيستامين', routeAr: 'فموي', frequencyAr: 'مرتين–ثلاث مرات يوميًا',
    dosing: { dog: { minMgPerKg: 2, maxMgPerKg: 4, maxTotalMg: 100 }, cat: { minMgPerKg: 2, maxMgPerKg: 4, maxTotalMg: 25 } },
    contraindicated: [], cautionsAr: 'حذر: الجلوكوما، احتباس البول، أمراض القلب.',
  },
  {
    key: 'praziquantel', nameAr: 'برازيكوانتيل', nameEn: 'Praziquantel',
    categoryAr: 'طارد ديدان شريطية', routeAr: 'فموي / حقن', frequencyAr: 'جرعة واحدة غالبًا',
    dosing: { dog: { minMgPerKg: 5, maxMgPerKg: 7.5, maxTotalMg: 340 }, cat: { minMgPerKg: 5, maxMgPerKg: 7.5, maxTotalMg: 75 } },
    contraindicated: [], cautionsAr: 'عالج البراغيث أيضًا لكسر دورة الدودة الشريطية.',
  },
];
export const drugByKey = (key: string): Drug | undefined => FORMULARY.find((d) => d.key === key);

const round2 = (n: number): number => Math.round(n * 100) / 100;
export type DoseResult =
  | {
      ok: true; drug: Drug; species: Species; weightKg: number;
      minMgPerKg: number; maxMgPerKg: number; maxTotalMg: number;
      lowMg: number; highMg: number; chosenMgPerKg: number; doseMg: number;
      capped: boolean; warnings: string[]; disclaimerAr: string; disclaimerEn: string;
    }
  | {
      ok: false; reason: 'unknown_drug' | 'invalid_weight' | 'contraindicated' | 'no_data' | 'out_of_range';
      message: string; drug?: Drug; disclaimerAr: string; disclaimerEn: string;
    };

/**
 * Weight-based dose. Contraindicated species are hard-blocked. A requested
 * mg/kg outside the curated range is refused (not silently clamped) so the
 * vet consciously re-checks; the per-dose cap is applied and flagged.
 */
export function calculateDose(
  drugKey: string, species: Species, weightKg: number, requestedMgPerKg?: number,
): DoseResult {
  const base = { disclaimerAr: DOSAGE_DISCLAIMER_AR, disclaimerEn: DOSAGE_DISCLAIMER_EN };
  const drug = drugByKey(drugKey);
  if (!drug) return { ok: false, reason: 'unknown_drug', message: 'الدواء غير موجود في الدليل المختصر', ...base };
  if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 200)
    return { ok: false, reason: 'invalid_weight', message: 'أدخل وزنًا صالحًا بالكيلوغرام', drug, ...base };
  if (drug.contraindicated.includes(species))
    return {
      ok: false, reason: 'contraindicated', drug,
      message: `⛔ ممنوع: ${drug.nameAr} محظور في ${SPECIES_AR[species]} — ${drug.cautionsAr}`, ...base,
    };
  const range = drug.dosing[species];
  if (!range)
    return {
      ok: false, reason: 'no_data', drug,
      message: `لا توجد بيانات جرعة في هذا الدليل المختصر لـ${SPECIES_AR[species]} — راجع مرجعًا متخصصًا`, ...base,
    };
  const chosen = requestedMgPerKg ?? (range.minMgPerKg + range.maxMgPerKg) / 2;
  if (!Number.isFinite(chosen) || chosen < range.minMgPerKg || chosen > range.maxMgPerKg)
    return {
      ok: false, reason: 'out_of_range', drug,
      message: `الجرعة المطلوبة خارج النطاق المرجعي (${range.minMgPerKg}–${range.maxMgPerKg} ملغ/كغ) — تحقق من مرجع حديث قبل المتابعة`, ...base,
    };
  const warnings: string[] = [drug.cautionsAr];
  const rawDose = chosen * weightKg;
  const capped = rawDose > range.maxTotalMg;
  if (capped) warnings.push(`تم تطبيق الحد الأقصى للجرعة الواحدة (${range.maxTotalMg} ملغ) بدل ${round2(rawDose)} ملغ.`);
  return {
    ok: true, drug, species, weightKg,
    minMgPerKg: range.minMgPerKg, maxMgPerKg: range.maxMgPerKg, maxTotalMg: range.maxTotalMg,
    lowMg: round2(Math.min(range.minMgPerKg * weightKg, range.maxTotalMg)),
    highMg: round2(Math.min(range.maxMgPerKg * weightKg, range.maxTotalMg)),
    chosenMgPerKg: round2(chosen),
    doseMg: round2(Math.min(rawDose, range.maxTotalMg)),
    capped, warnings, ...base,
  };
}

// ---------- Vaccination schedule ----------
export interface VaccineDef {
  key: string; nameAr: string; nameEn: string; species: Species[]; core: boolean;
  /** Puppy/kitten series ages in weeks. */
  seriesWeeks: number[];
  /** Months from last series dose to first booster. */
  boosterMonths: number;
  /** Months between boosters after that. */
  intervalMonths: number;
  noteAr: string;
}
// Simplified WSAVA-style core schedule. Local regulations / product labels /
// risk assessment may differ — the clinic's vet owns the final protocol.
export const VACCINES: VaccineDef[] = [
  {
    key: 'dhpp', nameAr: 'الخماسي (ديستمبر/بارفو…)', nameEn: 'DHPP (distemper combo)',
    species: ['dog'], core: true, seriesWeeks: [8, 12, 16], boosterMonths: 12, intervalMonths: 36,
    noteAr: 'أساسي للكلاب: سلسلة الجراء ثم معزّز بعد سنة ثم كل 3 سنوات.',
  },
  {
    key: 'fvrcp', nameAr: 'الثلاثي (هيربس/كاليسي/بانليكوبينيا)', nameEn: 'FVRCP',
    species: ['cat'], core: true, seriesWeeks: [8, 12, 16], boosterMonths: 12, intervalMonths: 36,
    noteAr: 'أساسي للقطط: سلسلة الصغار ثم معزّز بعد سنة ثم كل 3 سنوات.',
  },
  {
    key: 'rabies', nameAr: 'السعار (داء الكلب)', nameEn: 'Rabies',
    species: ['dog', 'cat'], core: true, seriesWeeks: [12], boosterMonths: 12, intervalMonths: 36,
    noteAr: 'أساسي وإلزامي قانونيًا في أماكن كثيرة؛ تحقق من التشريع المحلي وملصق المنتج.',
  },
  {
    key: 'leptospirosis', nameAr: 'اللبتوسبيروز', nameEn: 'Leptospirosis',
    species: ['dog'], core: false, seriesWeeks: [12, 16], boosterMonths: 12, intervalMonths: 12,
    noteAr: 'حسب المخاطر والمنطقة؛ معزّز سنوي.',
  },
  {
    key: 'bordetella', nameAr: 'سعال الكلاب (بورديتيلا)', nameEn: 'Bordetella',
    species: ['dog'], core: false, seriesWeeks: [12], boosterMonths: 12, intervalMonths: 12,
    noteAr: 'موصى به قبل الإقامة/الاختلاط بالكلاب؛ سنوي.',
  },
  {
    key: 'felv', nameAr: 'لوكيميا القطط', nameEn: 'FeLV',
    species: ['cat'], core: false, seriesWeeks: [8, 12], boosterMonths: 12, intervalMonths: 12,
    noteAr: 'للقطط المعرّضة للخارج/الاختلاط؛ افحص قبل التطعيم.',
  },
];
export const vaccineByKey = (key: string): VaccineDef | undefined => VACCINES.find((v) => v.key === key);
export const vaccinesForSpecies = (species: Species): VaccineDef[] =>
  VACCINES.filter((v) => v.species.includes(species));

export type DueStatus = 'overdue' | 'due' | 'upcoming' | 'unknown';
export const DUE_STATUS_AR: Record<DueStatus, string> = {
  overdue: 'متأخر', due: 'مستحق قريبًا', upcoming: 'قادم', unknown: 'غير معروف',
};
export function dueStatus(dueDate: string | null, today: string, reminderDays = 30): DueStatus {
  if (!dueDate) return 'unknown';
  const d = diffDays(today, dueDate);
  if (d < 0) return 'overdue';
  if (d <= reminderDays) return 'due';
  return 'upcoming';
}

/** Next due date given prior dose count (including the dose just given). */
export function nextVaccineDue(
  def: VaccineDef, birthDate: string | null, givenDate: string, dosesIncludingThis: number,
): string {
  if (dosesIncludingThis < def.seriesWeeks.length && birthDate)
    return addDays(birthDate, def.seriesWeeks[dosesIncludingThis] * 7);
  if (dosesIncludingThis <= def.seriesWeeks.length)
    return addMonthsClamped(givenDate, def.boosterMonths);
  return addMonthsClamped(givenDate, def.intervalMonths);
}

export interface ScheduleEntry {
  key: string; nameAr: string; nameEn: string; core: boolean; noteAr: string;
  dosesGiven: number; lastGiven: string | null; dueDate: string | null;
  status: DueStatus; daysUntilDue: number | null; nextDoseLabelAr: string;
}
/** Full schedule for one pet from its recorded vaccination history. */
export function vaccineSchedule(
  species: Species, birthDate: string | null,
  history: { vaccineKey: string; givenDate: string }[],
  today: string, reminderDays = 30,
): ScheduleEntry[] {
  return vaccinesForSpecies(species).map((def) => {
    const doses = history.filter((h) => h.vaccineKey === def.key)
      .map((h) => h.givenDate).sort();
    const lastGiven = doses[doses.length - 1] ?? null;
    let dueDate: string | null = null;
    let nextDoseLabelAr = '';
    if (doses.length < def.seriesWeeks.length) {
      nextDoseLabelAr = `جرعة السلسلة ${doses.length + 1} من ${def.seriesWeeks.length}`;
      dueDate = birthDate
        ? addDays(birthDate, def.seriesWeeks[doses.length] * 7)
        : lastGiven ? addDays(lastGiven, 28) : today;
    } else if (doses.length === def.seriesWeeks.length) {
      nextDoseLabelAr = 'المعزّز الأول';
      dueDate = addMonthsClamped(lastGiven!, def.boosterMonths);
    } else {
      nextDoseLabelAr = 'جرعة معزّزة';
      dueDate = addMonthsClamped(lastGiven!, def.intervalMonths);
    }
    return {
      key: def.key, nameAr: def.nameAr, nameEn: def.nameEn, core: def.core, noteAr: def.noteAr,
      dosesGiven: doses.length, lastGiven, dueDate,
      status: dueStatus(dueDate, today, reminderDays),
      daysUntilDue: dueDate ? diffDays(today, dueDate) : null,
      nextDoseLabelAr,
    };
  });
}

// ---------- Deworming ----------
/** Age-based interval: q2w to 12w, monthly to 6mo, then clinic interval (default quarterly). */
export function dewormIntervalDays(birthDate: string | null, today: string, adultIntervalDays = 90): number {
  if (!birthDate || !isDate(birthDate)) return adultIntervalDays;
  const weeks = ageWeeks(birthDate, today);
  if (weeks < 12) return 14;
  if (weeks < 26) return 30;
  return adultIntervalDays;
}
export function dewormingStatus(
  birthDate: string | null, lastGiven: string | null, today: string,
  adultIntervalDays = 90, reminderDays = 14,
): { nextDue: string; status: DueStatus; daysUntilDue: number; intervalDays: number } {
  const intervalDays = dewormIntervalDays(birthDate, today, adultIntervalDays);
  const nextDue = lastGiven
    ? addDays(lastGiven, intervalDays)
    : birthDate ? addDays(birthDate, 14) : today;
  return {
    nextDue, intervalDays,
    status: dueStatus(nextDue, today, reminderDays),
    daysUntilDue: diffDays(today, nextDue),
  };
}

// ---------- Boarding: capacity & pricing ----------
export type BoardingSize = 'small' | 'medium' | 'large';
export const BOARDING_SIZE_AR: Record<BoardingSize, string> = {
  small: 'صغير (≤10 كغ)', medium: 'متوسط (≤25 كغ)', large: 'كبير (>25 كغ)',
};
export const sizeFromWeight = (weightKg: number): BoardingSize =>
  weightKg <= 10 ? 'small' : weightKg <= 25 ? 'medium' : 'large';
export interface BoardingRates { smallMinor: number; mediumMinor: number; largeMinor: number }
export interface BoardingExtra { name: string; priceMinor: number; qty: number }
export type BoardingPrice =
  | { ok: true; nights: number; nightlyMinor: number; extrasMinor: number; totalMinor: number }
  | { ok: false; message: string };
export function boardingPrice(
  checkIn: string, checkOut: string, size: BoardingSize,
  rates: BoardingRates, extras: BoardingExtra[] = [],
): BoardingPrice {
  if (!isDate(checkIn) || !isDate(checkOut)) return { ok: false, message: 'تواريخ الإقامة غير صالحة' };
  const nights = diffDays(checkIn, checkOut);
  if (nights < 1) return { ok: false, message: 'يجب أن تكون المغادرة بعد الوصول بليلة واحدة على الأقل' };
  if (nights > 90) return { ok: false, message: 'أقصى إقامة 90 ليلة — تواصل مع العيادة لإقامة أطول' };
  const nightlyMinor = size === 'small' ? rates.smallMinor : size === 'medium' ? rates.mediumMinor : rates.largeMinor;
  const extrasMinor = extras.reduce(
    (s, e) => s + Math.max(0, Math.trunc(e.priceMinor)) * Math.max(0, Math.trunc(e.qty)), 0);
  return { ok: true, nights, nightlyMinor, extrasMinor, totalMinor: nights * nightlyMinor + extrasMinor };
}
/** Half-open [checkIn, checkOut): checkout day frees the kennel that night. */
export const datesOverlap = (aIn: string, aOut: string, bIn: string, bOut: string): boolean =>
  aIn < bOut && bIn < aOut;
export function boardingCapacity(
  capacity: number, overlappingActive: number,
): { ok: boolean; remaining: number; message?: string } {
  const remaining = Math.max(0, capacity - overlappingActive);
  return remaining > 0
    ? { ok: true, remaining }
    : { ok: false, remaining: 0, message: 'لا توجد أماكن إقامة متاحة في هذه التواريخ — اكتملت السعة' };
}
export const occupancyPct = (capacity: number, used: number): number =>
  capacity <= 0 ? 0 : Math.min(100, Math.round((used / capacity) * 100));

// ---------- Treatment plan costing ----------
export interface CostItem { name: string; qty: number; unitPriceMinor: number }
export function treatmentCost(
  items: CostItem[], discountPct = 0,
): { subtotalMinor: number; discountMinor: number; totalMinor: number; lines: (CostItem & { lineMinor: number })[] } {
  const lines = items.map((i) => ({
    ...i,
    qty: Math.max(0, i.qty),
    unitPriceMinor: Math.max(0, Math.trunc(i.unitPriceMinor)),
    lineMinor: Math.round(Math.max(0, i.qty) * Math.max(0, Math.trunc(i.unitPriceMinor))),
  }));
  const subtotalMinor = lines.reduce((s, l) => s + l.lineMinor, 0);
  const pct = Math.min(100, Math.max(0, discountPct));
  const discountMinor = Math.round((subtotalMinor * pct) / 100);
  return { subtotalMinor, discountMinor, totalMinor: subtotalMinor - discountMinor, lines };
}

// ---------- Inventory ----------
export type StockStatus = 'out' | 'low' | 'ok';
export const stockStatus = (qty: number, reorderLevel: number): StockStatus =>
  qty <= 0 ? 'out' : qty <= reorderLevel ? 'low' : 'ok';
export const STOCK_STATUS_AR: Record<StockStatus, string> = { out: 'نفد', low: 'منخفض', ok: 'متوفر' };
export function expiryStatus(expiryDate: string | null, today: string): 'expired' | 'soon' | 'ok' | 'none' {
  if (!expiryDate) return 'none';
  const d = diffDays(today, expiryDate);
  return d < 0 ? 'expired' : d <= 30 ? 'soon' : 'ok';
}

// ---------- Weight trend ----------
export function weightTrend(points: { date: string; weightKg: number }[]): {
  changeKg: number; direction: 'down' | 'up' | 'stable' | 'none'; first: number | null; last: number | null;
} {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length < 2) return { changeKg: 0, direction: 'none', first: sorted[0]?.weightKg ?? null, last: sorted[0]?.weightKg ?? null };
  const changeKg = Math.round((sorted[sorted.length - 1].weightKg - sorted[0].weightKg) * 10) / 10;
  return {
    changeKg, first: sorted[0].weightKg, last: sorted[sorted.length - 1].weightKg,
    direction: Math.abs(changeKg) < 0.2 ? 'stable' : changeKg < 0 ? 'down' : 'up',
  };
}

// ---------- CSV (UTF-8 BOM so Excel renders Arabic) ----------
export const csvCell = (v: string | number | null | undefined): string => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function buildCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return '\uFEFF' + [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
export const moneyAr = (minor: number, currency = 'ILS'): string => {
  const symbol = currency === 'ILS' ? '₪' : currency === 'JOD' ? 'د.أ' : currency === 'EGP' ? 'ج.م' : currency;
  return `${(minor / 100).toFixed(2)} ${symbol}`;
};
