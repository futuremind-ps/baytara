import { useState, type FormEvent } from 'react';
import { money, speciesIcon, STATUS_LABEL, type Any } from './api';
import { Badge, Empty, Field, Stat, useToast } from './ui';

async function portalCall(slug: string, action: string, body: Any): Promise<Any> {
  const res = await fetch(`/api/portal/${slug}/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'حدث خطأ غير متوقع');
  return data;
}

export default function Portal({ slug }: { slug: string }) {
  const toast = useToast();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [data, setData] = useState<Any>(null);
  const [busy, setBusy] = useState(false);
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [feeding, setFeeding] = useState('');

  const creds = { phone, code };
  const login = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { setData(await portalCall(slug, 'login', creds)); }
    catch (err) { toast((err as Error).message, 'err'); }
    finally { setBusy(false); }
  };
  const requestBoarding = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await portalCall(slug, 'boarding', { ...creds, checkIn, checkOut, feedingNotes: feeding });
      setData(r);
      toast(`تم حجز الإقامة: ${r.price.nights} ليلة بـ${money(r.price.totalMinor, r.clinic.currency)}`);
    } catch (err) { toast((err as Error).message, 'err'); }
    finally { setBusy(false); }
  };

  if (!data) return (
    <div className="auth-wrap">
      <div className="brand" style={{ textAlign: 'center' }}>بيطرة 🐾<small>بوابة مالك الحيوان</small></div>
      <form className="card" onSubmit={login} style={{ display: 'grid', gap: '.9rem' }}>
        <h2>دخول المالك</h2>
        <p className="muted">أدخل رقم هاتفك وكود حيوانك المطبوع على بطاقة التطعيم لعرض سجله ومواعيد تطعيماته وحجز إقامة.</p>
        <Field label="رقم الهاتف"><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0599…" required dir="ltr" /></Field>
        <Field label="كود الحيوان"><input value={code} onChange={(e) => setCode(e.target.value)} placeholder="BT-XXXXXX" required dir="ltr" /></Field>
        <button className="btn" disabled={busy}>{busy ? 'جارٍ الدخول…' : 'دخول'}</button>
        <p className="muted">تجريبي (بيانات خيالية): هاتف <span dir="ltr">0599111001</span> · كود <span dir="ltr">BT-DEMO01</span></p>
      </form>
    </div>
  );

  const pet = data.pet;
  return (
    <div className="portal-wrap">
      <div className="page-head">
        <div>
          <div className="brand">{data.clinic.name}</div>
          <div className="muted">أهلًا {data.owner.name} · {speciesIcon(pet.species)} {pet.name} ({pet.code})</div>
        </div>
        <button className="btn ghost" onClick={() => setData(null)}>خروج</button>
      </div>

      <div className="grid" style={{ marginBottom: '1rem' }}>
        <Stat label="الحيوان" value={`${speciesIcon(pet.species)} ${pet.name}`}
          hint={`${pet.speciesAr}${pet.breed ? ` · ${pet.breed}` : ''} · ${pet.ageLabel}`} />
        <Stat label="الوزن" value={pet.weight_kg ? `${pet.weight_kg} كغ` : '—'}
          hint={pet.allergies ? `حساسية: ${pet.allergies}` : 'لا حساسية مسجلة'} />
        <Stat label="تطعيمات تحتاج متابعة" value={pet.vaccinesDue}
          hint={pet.vaccinesOverdue ? `منها ${pet.vaccinesOverdue} متأخر` : 'لا متأخرات'} />
        <Stat label="طرد الديدان القادم" value={pet.deworm.nextDue}
          hint={STATUS_LABEL[pet.deworm.status] ?? pet.deworm.status} />
      </div>

      <h2 style={{ margin: '1rem 0 .8rem' }}>بطاقة التطعيم</h2>
      <div className="print-area">
        <div className="clinic-name">{data.clinic.name}</div>
        <div>{speciesIcon(pet.species)} {pet.name} · {pet.speciesAr}{pet.breed ? ` · ${pet.breed}` : ''} · المالك: {data.owner.name}</div>
        <img src={data.qr} alt="QR بطاقة التطعيم" />
        <div className="code" dir="ltr">{pet.code}</div>
        {data.vaccinations.length === 0
          ? <p>لا تطعيمات مسجلة بعد</p>
          : (
            <table>
              <thead><tr><th>التطعيم</th><th>التاريخ</th><th>الموعد القادم</th></tr></thead>
              <tbody>
                {data.vaccinations.map((v: Any) => (
                  <tr key={v.id}><td>{v.vaccine_name}</td><td dir="ltr">{v.given_date}</td><td dir="ltr">{v.next_due_date ?? '—'}</td></tr>
                ))}
              </tbody>
            </table>
          )}
      </div>
      <div className="row-actions no-print" style={{ marginTop: '.6rem' }}>
        <button className="btn ghost small" onClick={() => window.print()}>🖨️ طباعة البطاقة</button>
      </div>

      <h2 style={{ margin: '1.4rem 0 .8rem' }}>جدول التطعيمات القادمة</h2>
      {pet.schedule.length === 0 ? <Empty text="لا جدول تطعيمات لهذا النوع" /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>التطعيم</th><th>الجرعة القادمة</th><th>الموعد</th><th>الحالة</th></tr></thead>
          <tbody>
            {pet.schedule.map((s: Any) => (
              <tr key={s.key}>
                <td>{s.nameAr}{s.core ? ' ⭐' : ''}</td><td>{s.nextDoseLabelAr}</td>
                <td dir="ltr">{s.dueDate}</td><td><Badge status={s.status} /></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      <h2 style={{ margin: '1.4rem 0 .8rem' }}>حجز إقامة (فندقة)</h2>
      <form className="card" onSubmit={requestBoarding} style={{ display: 'grid', gap: '.8rem' }}>
        <div className="form-grid">
          <Field label="تاريخ الوصول"><input type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} required /></Field>
          <Field label="تاريخ المغادرة"><input type="date" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} required /></Field>
        </div>
        <Field label="ملاحظات التغذية"><input value={feeding} onChange={(e) => setFeeding(e.target.value)} placeholder="نوع الطعام، أدوية، عادات…" /></Field>
        <button className="btn" disabled={busy}>{busy ? 'جارٍ الحجز…' : 'طلب الحجز'}</button>
        <p className="muted">السعر يُحسب حسب الحجم وعدد الليالي ويظهر فور تأكيد الحجز.</p>
      </form>
      {data.boarding.length > 0 && (
        <div className="table-wrap" style={{ marginTop: '1rem' }}><table>
          <thead><tr><th>الوصول</th><th>المغادرة</th><th>ليالٍ</th><th>الحالة</th><th>الإجمالي</th></tr></thead>
          <tbody>
            {data.boarding.map((b: Any) => (
              <tr key={b.id}>
                <td dir="ltr">{b.check_in}</td><td dir="ltr">{b.check_out}</td><td>{b.nights}</td>
                <td><Badge status={b.status} /></td><td>{money(b.total_minor, data.clinic.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      <h2 style={{ margin: '1.4rem 0 .8rem' }}>الزيارات الأخيرة</h2>
      {data.visits.length === 0 ? <Empty text="لا زيارات مسجلة بعد" /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>التاريخ</th><th>السبب</th><th>التقييم</th><th>الخطة</th></tr></thead>
          <tbody>
            {data.visits.map((v: Any) => (
              <tr key={v.id}><td dir="ltr">{v.visit_date}</td><td>{v.reason}</td><td>{v.assessment}</td><td>{v.plan}</td></tr>
            ))}
          </tbody>
        </table></div>
      )}
      {data.siblings.length > 0 && (
        <p className="muted" style={{ marginTop: '1rem' }}>
          حيواناتك الأخرى في العيادة: {data.siblings.map((s: Any) => `${speciesIcon(s.species)} ${s.name} (${s.code})`).join(' · ')}
          {' '}— ادخل بكود كل حيوان لعرض سجله.
        </p>
      )}
    </div>
  );
}
