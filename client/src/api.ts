const TOKEN_KEY = 'baytara-token';
export const getToken = () => localStorage.getItem(TOKEN_KEY) ?? '';
export const setToken = (t: string) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Any = any;

export async function api<T = Any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || 'حدث خطأ غير متوقع');
  return data;
}
export async function downloadCsv(path: string, filename: string) {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error('تعذّر تنزيل التقرير');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
export const money = (minor: number, currency = 'ILS') => {
  const symbol = currency === 'ILS' ? '₪' : currency === 'JOD' ? 'د.أ' : currency === 'EGP' ? 'ج.م' : currency;
  return `${((minor ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${symbol}`;
};
export const toMinor = (v: string) => Math.round((parseFloat(v) || 0) * 100);
export const STATUS_LABEL: Record<string, string> = {
  overdue: 'متأخر', due: 'مستحق قريبًا', upcoming: 'قادم', unknown: 'غير معروف',
  booked: 'محجوز', checked_in: 'داخل العيادة', checked_out: 'غادر', cancelled: 'ملغي',
  done: 'مكتملة', open: 'مفتوحة',
  out: 'نفد', low: 'منخفض', ok: 'متوفر',
  expired: 'منتهي الصلاحية', soon: 'ينتهي قريبًا', none: '—',
  dog: 'كلب', cat: 'قط', rabbit: 'أرنب', bird: 'طائر', other: 'أخرى',
  small: 'صغير', medium: 'متوسط', large: 'كبير',
  med: 'دواء', food: 'طعام', supply: 'مستلزمات',
};
export const SPECIES_OPTIONS: [string, string][] = [
  ['dog', '🐶 كلب'], ['cat', '🐱 قط'], ['rabbit', '🐰 أرنب'], ['bird', '🐦 طائر'], ['other', '🐾 أخرى'],
];
export const speciesIcon = (s: string) =>
  s === 'dog' ? '🐶' : s === 'cat' ? '🐱' : s === 'rabbit' ? '🐰' : s === 'bird' ? '🐦' : '🐾';
