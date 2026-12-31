import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  api, downloadCsv, getToken, money, setToken, speciesIcon, toMinor,
  SPECIES_OPTIONS, STATUS_LABEL, type Any,
} from './api';
import { Badge, Empty, ErrorState, Field, Modal, Spinner, Stat, ToastProvider, useToast } from './ui';
import Portal from './Portal';

function useLoad<T = Any>(path: string, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let live = true; setError('');
    api<T>(path).then((d) => live && setData(d)).catch((e: Error) => live && setError(e.message));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  return { data, error, reload, loading: !data && !error };
}
const errToast = (toast: (t: string, k?: 'ok' | 'err') => void) => (e: unknown) => toast((e as Error).message, 'err');
const todayStr = () => new Date().toISOString().slice(0, 10);

const FEATURES: [string, string, string][] = [
  ['🐾', 'مرضى وملّاك', 'سجل كامل لكل حيوان: النوع والسلالة والوزن والحساسية، مرتبط بمالكه ورقم هاتفه.'],
  ['💊', 'حاسبة جرعات بالوزن', 'دليل دوائي مختصر بنطاقات ملغ/كغ وحدود قصوى وتنبيهات موانع — مع إلزام الطبيب بالتحقق من كل جرعة.'],
  ['💉', 'تطعيمات لا تُنسى', 'جدول أساسي للكلاب والقطط (سلسلة الصغار والمعزّزات) وقائمة مستحق/متأخر وطرد ديدان حسب العمر.'],
  ['🏠', 'فندقة بسعة حقيقية', 'حجوزات إقامة بفحص سعة وتسعير ليلي حسب الحجم وإضافات — وبوابة مالك للحجز من الهاتف.'],
  ['🩺', 'زيارات SOAP', 'ملاحظات سريرية منظمة (شكوى/فحص/تقييم/خطة) ووصفات محسوبة الجرعة وتكلفة خطة علاج واضحة.'],
  ['📦', 'مخزون وتنبيهات', 'أدوية وطعام ومستلزمات مع حد إعادة طلب وتنبيه نفاد وانتهاء صلاحية — وتقارير CSV بالعربية.'],
];

function Landing({ go }: { go: (v: 'login' | 'register') => void }) {
  return (
    <div className="hero">
      <div className="brand">بيطرة 🐾 · Baytara</div>
      <h1>عيادتك البيطرية تُدار <span>بالعربية</span>،<br />من التطعيم إلى الفندقة</h1>
      <p>مرضى وزيارات ووصفات محسوبة بالوزن وجداول تطعيم وإقامة ومخزون — نظام واحد عربي أولًا (RTL) مصمم لواقع العيادات البيطرية في فلسطين والمنطقة، مع بوابة مالك وبطاقة تطعيم بـQR.</p>
      <div className="actions">
        <button className="btn" onClick={() => go('register')}>أنشئ عيادتك مجانًا</button>
        <button className="btn ghost" onClick={() => go('login')}>تسجيل الدخول</button>
        <a className="btn ghost" href="/owner/rifq">جرّب بوابة المالك التجريبية</a>
      </div>
      <div className="grid">
        {FEATURES.map(([icon, title, text]) => (
          <div className="card feature" key={title}><div className="icon">{icon}</div><h3>{title}</h3><p className="muted">{text}</p></div>
        ))}
      </div>
      <p className="muted" style={{ marginTop: '2.5rem' }}>FutureMind Technologies · مشروع مفتوح المصدر (MIT) · بيانات العرض خيالية بالكامل · حاسبة الجرعات مرجع مختصر لا يغني عن تحقق الطبيب المعالج</p>
    </div>
  );
}

function AuthForm({ mode, go, onDone }: { mode: 'login' | 'register'; go: (v: 'landing' | 'login' | 'register') => void; onDone: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ clinicName: '', slug: '', city: '', name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api(`/api/auth/${mode}`, { method: 'POST', body: form });
      setToken(r.token); toast(mode === 'register' ? 'أهلًا بك في بيطرة!' : 'مرحبًا بعودتك'); onDone();
    } catch (err) { errToast(toast)(err); } finally { setBusy(false); }
  };
  return (
    <div className="auth-wrap">
      <button className="btn ghost small" onClick={() => go('landing')}>→ الرئيسية</button>
      <form className="card" onSubmit={submit} style={{ display: 'grid', gap: '.9rem', marginTop: '1rem' }}>
        <h2>{mode === 'register' ? 'إنشاء حساب عيادة جديدة' : 'تسجيل الدخول'}</h2>
        {mode === 'register' && <>
          <Field label="اسم العيادة"><input value={form.clinicName} onChange={set('clinicName')} required placeholder="عيادة الرفق البيطرية" /></Field>
          <Field label="رابط العيادة (إنجليزي)"><input value={form.slug} onChange={set('slug')} required dir="ltr" placeholder="my-clinic" /></Field>
          <div className="form-grid">
            <Field label="المدينة"><input value={form.city} onChange={set('city')} /></Field>
            <Field label="اسمك"><input value={form.name} onChange={set('name')} required /></Field>
          </div>
        </>}
        <Field label="البريد الإلكتروني"><input type="email" value={form.email} onChange={set('email')} required dir="ltr" placeholder="you@clinic.ps" /></Field>
        <Field label="كلمة المرور"><input type="password" value={form.password} onChange={set('password')} required dir="ltr" /></Field>
        <button className="btn" disabled={busy}>{busy ? 'جارٍ…' : mode === 'register' ? 'إنشاء العيادة' : 'دخول'}</button>
        {mode === 'login'
          ? <p className="muted">حساب تجريبي خيالي: <span dir="ltr">demo@baytara.app / demo1234</span> · لا حساب بعد؟ <a href="#" onClick={(e) => { e.preventDefault(); go('register'); }}>أنشئ عيادتك</a></p>
          : <p className="muted">لديك حساب؟ <a href="#" onClick={(e) => { e.preventDefault(); go('login'); }}>سجّل الدخول</a></p>}
      </form>
    </div>
  );
}

type Page = 'dashboard' | 'pets' | 'owners' | 'visits' | 'dosage' | 'vaccines' | 'boarding' | 'inventory' | 'reports' | 'settings';
const NAV: [Page, string][] = [
  ['dashboard', '🏠 لوحة التحكم'], ['pets', '🐾 الحيوانات'], ['owners', '👥 الملّاك'],
  ['visits', '🩺 الزيارات'], ['dosage', '💊 حاسبة الجرعات'], ['vaccines', '💉 التطعيمات المستحقة'],
  ['boarding', '🏠 الفندقة'], ['inventory', '📦 المخزون'], ['reports', '📊 التقارير'], ['settings', '⚙️ الإعدادات'],
];

export default function App() {
  return <ToastProvider><Root /></ToastProvider>;
}

function Root() {
  const portalMatch = window.location.pathname.match(/^\/owner\/([^/]+)/);
  const [view, setView] = useState<'landing' | 'login' | 'register'>('landing');
  const [authed, setAuthed] = useState(Boolean(getToken()));
  const [page, setPage] = useState<Page>('dashboard');
  const [petId, setPetId] = useState<number | null>(null);
  const me = useLoad(authed ? '/api/me' : '/api/health', [authed]);
  if (portalMatch) return <Portal slug={decodeURIComponent(portalMatch[1])} />;
  if (!authed) return view === 'landing'
    ? <Landing go={setView} />
    : <AuthForm mode={view} go={setView} onDone={() => setAuthed(true)} />;
  if (me.loading) return <Spinner />;
  if (me.error || !me.data?.clinic) {
    return <div className="auth-wrap"><ErrorState text="انتهت الجلسة — سجّل الدخول مجددًا" />
      <button className="btn" onClick={() => { setToken(''); setAuthed(false); setView('login'); }}>تسجيل الدخول</button></div>;
  }
  const clinic = me.data.clinic;
  const openPet = (id: number) => { setPetId(id); setPage('pets'); };
  const pages: Record<Page, ReactNode> = {
    dashboard: <Dashboard clinic={clinic} openPet={openPet} go={setPage} />,
    pets: petId
      ? <PetDetail id={petId} clinic={clinic} back={() => setPetId(null)} />
      : <Pets clinic={clinic} openPet={openPet} />,
    owners: <Owners clinic={clinic} openPet={openPet} />,
    visits: <Visits clinic={clinic} openPet={openPet} />,
    dosage: <Dosage />,
    vaccines: <VaccinesDue clinic={clinic} openPet={openPet} />,
    boarding: <Boarding clinic={clinic} />,
    inventory: <Inventory clinic={clinic} />,
    reports: <Reports clinic={clinic} />,
    settings: <Settings clinic={clinic} reloadMe={me.reload} />,
  };
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">بيطرة 🐾<small>{clinic.name}</small></div>
        {NAV.map(([p, label]) => (
          <button key={p} className={`nav-btn ${page === p ? 'active' : ''}`}
            onClick={() => { setPage(p); if (p !== 'pets') setPetId(null); }}>{label}</button>
        ))}
        <div className="spacer" style={{ flex: 1 }} />
        <button className="nav-btn" onClick={() => { setToken(''); setAuthed(false); }}>
          🚪 <span className="logout-label">خروج ({me.data.user.name})</span>
        </button>
      </aside>
      <main className="main">{pages[page]}</main>
    </div>
  );
}

function Dashboard({ clinic, openPet, go }: { clinic: Any; openPet: (id: number) => void; go: (p: Page) => void }) {
  const { data, error, loading, reload } = useLoad('/api/dashboard');
  if (loading) return <Spinner />;
  if (error) return <ErrorState text={error} retry={reload} />;
  const d = data;
  return (
    <>
      <div className="page-head"><h1>🏠 {clinic.name}</h1>
        <div className="row-actions">
          <button className="btn ghost" onClick={() => go('vaccines')}>💉 المستحقات ({d.vaccinesDue})</button>
          <button className="btn" onClick={() => go('visits')}>🩺 زيارة جديدة</button>
        </div>
      </div>
      <div className="grid" style={{ marginBottom: '1rem' }}>
        <Stat label="الحيوانات المسجلة" value={d.totalPets}
          hint={Object.entries(d.petsBySpecies).map(([s, c]) => `${speciesIcon(s)} ${c}`).join(' · ')} />
        <Stat label="الملّاك" value={d.totalOwners} />
        <Stat label="زيارات اليوم / الشهر" value={`${d.visitsToday} / ${d.visitsThisMonth}`} />
        <Stat label="إيراد الشهر (كشف+فندقة)" value={money(d.revenueThisMonthMinor, clinic.currency)} />
        <Stat label="تطعيمات متأخرة" value={d.vaccinesOverdue} hint={`مستحقة قريبًا: ${d.vaccinesDue - d.vaccinesOverdue}`} />
        <Stat label="طرد ديدان مستحق" value={d.dewormsDue} />
        <Stat label="نزلاء الفندقة اليوم" value={`${d.boardingInHouse} / ${d.boardingCapacity}`} hint={`إشغال ${d.boardingOccupancyPct}%`} />
        <Stat label="أصناف مخزون منخفضة" value={d.lowStockCount} />
      </div>
      <div className="grid2">
        <div className="card">
          <h3>💉 تطعيمات تحتاج متابعة</h3>
          {d.dueVaccines.length === 0 ? <Empty text="لا مستحقات — كل التطعيمات محدّثة 🎉" /> : (
            <table><tbody>
              {d.dueVaccines.map((v: Any, i: number) => (
                <tr key={i}>
                  <td><a href="#" onClick={(e) => { e.preventDefault(); openPet(v.petId); }}>{speciesIcon(v.species)} {v.petName}</a>
                    <div className="muted">{v.nameAr} · {v.ownerName}</div></td>
                  <td dir="ltr">{v.dueDate}</td>
                  <td><Badge status={v.status} /></td>
                </tr>
              ))}
            </tbody></table>
          )}
        </div>
        <div className="card">
          <h3>🏠 إقامات قادمة</h3>
          {d.upcomingBoarding.length === 0 ? <Empty text="لا حجوزات إقامة قادمة" /> : (
            <table><tbody>
              {d.upcomingBoarding.map((b: Any) => (
                <tr key={b.id}>
                  <td>{b.pet_name}<div className="muted">{b.owner_name}</div></td>
                  <td dir="ltr">{b.check_in} ← {b.check_out}</td>
                  <td>{money(b.total_minor, clinic.currency)}</td>
                </tr>
              ))}
            </tbody></table>
          )}
          <h3 style={{ marginTop: '1rem' }}>📦 تنبيه مخزون</h3>
          {d.lowStock.length === 0 ? <p className="muted">المخزون سليم</p> : (
            <table><tbody>
              {d.lowStock.map((i: Any) => (
                <tr key={i.id}><td>{i.name}</td><td>{i.stock_qty} {i.unit}</td><td><Badge status={i.stockStatus} /></td></tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>
      <div className="card" style={{ marginTop: '1rem' }}>
        <h3>🩺 أحدث الزيارات</h3>
        {d.recentVisits.length === 0 ? <Empty text="لا زيارات بعد" /> : (
          <table><tbody>
            {d.recentVisits.map((v: Any) => (
              <tr key={v.id}>
                <td dir="ltr">{v.visit_date}</td>
                <td><a href="#" onClick={(e) => { e.preventDefault(); openPet(v.pet_id); }}>{v.pet_name}</a>
                  <span className="muted"> · {v.owner_name}</span></td>
                <td>{v.reason}</td><td>{money(v.fee_minor, clinic.currency)}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
    </>
  );
}

function PetForm({ owners, initial, onSave, busy }: {
  owners: Any[]; initial?: Any; onSave: (body: Any) => void; busy: boolean;
}) {
  const [f, setF] = useState({
    ownerId: initial?.owner_id ?? owners[0]?.id ?? '', name: initial?.name ?? '',
    species: initial?.species ?? 'dog', breed: initial?.breed ?? '', sex: initial?.sex ?? '',
    birthDate: initial?.birth_date ?? '', weightKg: initial?.weight_kg ?? '',
    allergies: initial?.allergies ?? '', neutered: Boolean(initial?.neutered), notes: initial?.notes ?? '',
  });
  const set = (k: string) => (e: Any) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave({ ...f, ownerId: Number(f.ownerId), weightKg: f.weightKg === '' ? null : Number(f.weightKg) }); }}
      style={{ display: 'grid', gap: '.8rem' }}>
      {!initial && (
        <Field label="المالك">
          <select value={f.ownerId} onChange={set('ownerId')} required>
            {owners.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.phone})</option>)}
          </select>
        </Field>
      )}
      <div className="form-grid">
        <Field label="اسم الحيوان"><input value={f.name} onChange={set('name')} required /></Field>
        <Field label="النوع">
          <select value={f.species} onChange={set('species')}>
            {SPECIES_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="السلالة"><input value={f.breed} onChange={set('breed')} /></Field>
        <Field label="الجنس">
          <select value={f.sex} onChange={set('sex')}>
            <option value="">—</option><option>ذكر</option><option>أنثى</option>
          </select>
        </Field>
        <Field label="تاريخ الولادة"><input type="date" value={f.birthDate} onChange={set('birthDate')} /></Field>
        <Field label="الوزن (كغ)"><input type="number" step="0.1" min="0" value={f.weightKg} onChange={set('weightKg')} dir="ltr" /></Field>
      </div>
      <Field label="حساسية معروفة"><input value={f.allergies} onChange={set('allergies')} placeholder="مثال: دجاج، بنسلين…" /></Field>
      <label style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
        <input type="checkbox" checked={f.neutered} onChange={set('neutered')} style={{ width: 'auto' }} /> معقّم / مخصي
      </label>
      <Field label="ملاحظات"><textarea value={f.notes} onChange={set('notes')} rows={2} /></Field>
      <button className="btn" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
    </form>
  );
}

function Pets({ clinic, openPet }: { clinic: Any; openPet: (id: number) => void }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [species, setSpecies] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const path = `/api/pets?q=${encodeURIComponent(q)}${species ? `&species=${species}` : ''}`;
  const { data, error, loading, reload } = useLoad(path, [q, species]);
  const ownersLoad = useLoad('/api/owners');
  void clinic;
  const create = async (body: Any) => {
    setBusy(true);
    try {
      const r = await api('/api/pets', { method: 'POST', body });
      toast(`سُجّل ${r.pet.name} بكود ${r.pet.code}`); setShowNew(false); reload();
    } catch (e) { errToast(toast)(e); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="page-head"><h1>🐾 الحيوانات</h1>
        <button className="btn" onClick={() => setShowNew(true)}>+ حيوان جديد</button></div>
      <div className="toolbar">
        <input placeholder="ابحث بالاسم أو الكود أو المالك…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={species} onChange={(e) => setSpecies(e.target.value)}>
          <option value="">كل الأنواع</option>
          {SPECIES_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      {loading ? <Spinner /> : error ? <ErrorState text={error} retry={reload} />
        : data.pets.length === 0 ? <Empty text="لا حيوانات مطابقة — سجّل أول مريض" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>الحيوان</th><th>الكود</th><th>المالك</th><th>العمر</th><th>الوزن</th><th>تطعيمات</th><th>طرد ديدان</th></tr></thead>
            <tbody>
              {data.pets.map((p: Any) => (
                <tr key={p.id}>
                  <td><a href="#" onClick={(e) => { e.preventDefault(); openPet(p.id); }}>
                    {speciesIcon(p.species)} {p.name}</a>
                    <div className="muted">{p.speciesAr}{p.breed ? ` · ${p.breed}` : ''}{p.allergies ? ` · ⚠️ ${p.allergies}` : ''}</div></td>
                  <td dir="ltr">{p.code}</td>
                  <td>{p.ownerName}<div className="muted" dir="ltr">{p.ownerPhone}</div></td>
                  <td>{p.ageLabel}</td>
                  <td>{p.weight_kg ? `${p.weight_kg} كغ` : '—'}</td>
                  <td>{p.vaccinesOverdue > 0
                    ? <Badge status="overdue" label={`${p.vaccinesOverdue} متأخر`} />
                    : p.vaccinesDue > 0 ? <Badge status="due" label={`${p.vaccinesDue} مستحق`} />
                    : <Badge status="upcoming" label="محدّثة" />}</td>
                  <td><Badge status={p.deworm.status} /><div className="muted" dir="ltr">{p.deworm.nextDue}</div></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      {showNew && (
        <Modal title="تسجيل حيوان جديد" onClose={() => setShowNew(false)}>
          {ownersLoad.data?.owners?.length
            ? <PetForm owners={ownersLoad.data.owners} onSave={create} busy={busy} />
            : <Empty text="أضف مالكًا أولًا من صفحة الملّاك" />}
        </Modal>
      )}
    </>
  );
}

function PetDetail({ id, clinic, back }: { id: number; clinic: Any; back: () => void }) {
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(`/api/pets/${id}`);
  const formulary = useLoad('/api/formulary');
  const [modal, setModal] = useState<'' | 'edit' | 'vaccine' | 'deworm' | 'card'>('');
  const [card, setCard] = useState<Any>(null);
  const [busy, setBusy] = useState(false);
  const [vaccForm, setVaccForm] = useState({ vaccineKey: '', givenDate: todayStr(), batch: '', price: '' });
  if (loading) return <Spinner />;
  if (error) return <ErrorState text={error} retry={reload} />;
  const pet = data.pet;
  const act = async (fn: () => Promise<Any>, msg: string) => {
    setBusy(true);
    try { await fn(); toast(msg); setModal(''); reload(); }
    catch (e) { errToast(toast)(e); } finally { setBusy(false); }
  };
  const showCard = async () => {
    try { setCard(await api(`/api/pets/${id}/vaccine-card`)); setModal('card'); }
    catch (e) { errToast(toast)(e); }
  };
  const vaccinesForPet = (formulary.data?.vaccines ?? []).filter((v: Any) => v.species.includes(pet.species));
  return (
    <>
      <div className="page-head">
        <div>
          <button className="btn ghost small" onClick={back}>→ الحيوانات</button>
          <h1 style={{ marginTop: '.5rem' }}>{speciesIcon(pet.species)} {pet.name}
            <span className="muted" style={{ fontSize: '1rem' }}> · {pet.code}</span></h1>
          <div className="muted">
            {pet.speciesAr}{pet.breed ? ` · ${pet.breed}` : ''}{pet.sex ? ` · ${pet.sex}` : ''} · {pet.ageLabel}
            {pet.weight_kg ? ` · ${pet.weight_kg} كغ` : ''}{pet.neutered ? ' · معقّم' : ''}
            {' '}· المالك: {pet.ownerName} (<span dir="ltr">{pet.ownerPhone}</span>)
          </div>
          {pet.allergies && <div className="disclaimer" style={{ marginTop: '.6rem' }}>⚠️ حساسية مسجلة: {pet.allergies}</div>}
        </div>
        <div className="row-actions">
          <button className="btn ghost" onClick={showCard}>🪪 بطاقة التطعيم QR</button>
          <button className="btn ghost" onClick={() => setModal('edit')}>✏️ تعديل</button>
          <button className="btn" onClick={() => setModal('vaccine')}>💉 تسجيل تطعيم</button>
          <button className="btn" onClick={() => setModal('deworm')}>🪱 طرد ديدان</button>
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <h3>💉 جدول التطعيمات</h3>
          {pet.schedule.length === 0 ? <Empty text="لا جدول تطعيمات قياسي لهذا النوع" /> : (
            <table><thead><tr><th>التطعيم</th><th>جرعات</th><th>آخر جرعة</th><th>الموعد القادم</th><th>الحالة</th></tr></thead>
              <tbody>
                {pet.schedule.map((s: Any) => (
                  <tr key={s.key}>
                    <td>{s.nameAr}{s.core ? ' ⭐' : ''}<div className="muted">{s.nextDoseLabelAr}</div></td>
                    <td>{s.dosesGiven}</td>
                    <td dir="ltr">{s.lastGiven ?? '—'}</td>
                    <td dir="ltr">{s.dueDate}</td>
                    <td><Badge status={s.status} /></td>
                  </tr>
                ))}
              </tbody></table>
          )}
          <p className="muted">⭐ أساسي. الجدول مبسّط بأسلوب WSAVA — البروتوكول النهائي وفق الطبيب والتشريع المحلي وملصق المنتج.</p>
          <h3 style={{ marginTop: '1rem' }}>🪱 طرد الديدان</h3>
          <p>الموعد القادم: <b dir="ltr">{pet.deworm.nextDue}</b> <Badge status={pet.deworm.status} />
            <span className="muted"> (كل {pet.deworm.intervalDays} يومًا حسب العمر)</span></p>
        </div>
        <div className="card">
          <h3>🩺 الزيارات</h3>
          {data.visits.length === 0 ? <Empty text="لا زيارات بعد" /> : (
            <table><tbody>
              {data.visits.map((v: Any) => (
                <tr key={v.id}>
                  <td dir="ltr">{v.visit_date}</td>
                  <td>{v.reason}<div className="muted">{v.assessment}</div></td>
                  <td>{v.weight_kg ? `${v.weight_kg} كغ` : ''}</td>
                  <td>{money(v.fee_minor, clinic.currency)}</td>
                </tr>
              ))}
            </tbody></table>
          )}
          {data.trend.direction !== 'none' && (
            <p className="muted">اتجاه الوزن: {data.trend.first} ← {data.trend.last} كغ
              ({data.trend.changeKg > 0 ? '+' : ''}{data.trend.changeKg})</p>
          )}
          <h3 style={{ marginTop: '1rem' }}>💊 الوصفات</h3>
          {data.prescriptions.length === 0 ? <Empty text="لا وصفات بعد" /> : (
            <table><tbody>
              {data.prescriptions.map((p: Any) => (
                <tr key={p.id}>
                  <td>{p.drug_name}<div className="muted">{p.frequency} · {p.duration_days} يوم</div></td>
                  <td dir="ltr">{p.dose_mg} mg</td>
                  <td className="muted" dir="ltr">{p.mg_per_kg} mg/kg</td>
                </tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>

      <div className="grid2" style={{ marginTop: '1rem' }}>
        <div className="card">
          <h3>سجل التطعيمات</h3>
          {data.vaccinations.length === 0 ? <Empty text="لا تطعيمات مسجلة" /> : (
            <table><thead><tr><th>التطعيم</th><th>التاريخ</th><th>القادم</th><th>الدفعة</th><th></th></tr></thead>
              <tbody>
                {data.vaccinations.map((v: Any) => (
                  <tr key={v.id}>
                    <td>{v.vaccine_name}</td><td dir="ltr">{v.given_date}</td>
                    <td dir="ltr">{v.next_due_date ?? '—'}</td><td>{v.batch || '—'}</td>
                    <td><button className="btn danger small" disabled={busy}
                      onClick={() => act(() => api(`/api/vaccinations/${v.id}`, { method: 'DELETE' }), 'حُذف سجل التطعيم')}>حذف</button></td>
                  </tr>
                ))}
              </tbody></table>
          )}
        </div>
        <div className="card">
          <h3>🏠 سجل الفندقة</h3>
          {data.boarding.length === 0 ? <Empty text="لا إقامات سابقة" /> : (
            <table><tbody>
              {data.boarding.map((b: Any) => (
                <tr key={b.id}>
                  <td dir="ltr">{b.check_in} ← {b.check_out}</td>
                  <td>{b.nights} ليلة</td><td><Badge status={b.status} /></td>
                  <td>{money(b.total_minor, clinic.currency)}</td>
                </tr>
              ))}
            </tbody></table>
          )}
          <h3 style={{ marginTop: '1rem' }}>🪱 سجل طرد الديدان</h3>
          {data.dewormings.length === 0 ? <Empty text="لا جرعات مسجلة" /> : (
            <table><tbody>
              {data.dewormings.map((d: Any) => (
                <tr key={d.id}><td dir="ltr">{d.given_date}</td><td>{d.product}</td><td dir="ltr">{d.next_due_date}</td></tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>

      {modal === 'edit' && (
        <Modal title={`تعديل ${pet.name}`} onClose={() => setModal('')}>
          <PetForm owners={[]} initial={pet} busy={busy}
            onSave={(body) => act(() => api(`/api/pets/${id}`, { method: 'PATCH', body }), 'حُفظت التعديلات')} />
        </Modal>
      )}
      {modal === 'vaccine' && (
        <Modal title={`تسجيل تطعيم لـ${pet.name}`} onClose={() => setModal('')}>
          <form style={{ display: 'grid', gap: '.8rem' }} onSubmit={(e) => {
            e.preventDefault();
            act(() => api(`/api/pets/${id}/vaccinations`, {
              method: 'POST',
              body: { vaccineKey: vaccForm.vaccineKey || vaccinesForPet[0]?.key, givenDate: vaccForm.givenDate, batch: vaccForm.batch, priceMinor: toMinor(vaccForm.price) },
            }), 'سُجّل التطعيم');
          }}>
            <Field label="التطعيم">
              <select value={vaccForm.vaccineKey} onChange={(e) => setVaccForm({ ...vaccForm, vaccineKey: e.target.value })} required>
                <option value="">اختر…</option>
                {vaccinesForPet.map((v: Any) => <option key={v.key} value={v.key}>{v.nameAr}{v.core ? ' ⭐' : ''}</option>)}
              </select>
            </Field>
            <div className="form-grid">
              <Field label="تاريخ الإعطاء"><input type="date" value={vaccForm.givenDate} onChange={(e) => setVaccForm({ ...vaccForm, givenDate: e.target.value })} /></Field>
              <Field label="رقم الدفعة"><input value={vaccForm.batch} onChange={(e) => setVaccForm({ ...vaccForm, batch: e.target.value })} dir="ltr" /></Field>
              <Field label={`السعر (${clinic.currency})`}><input type="number" step="0.01" min="0" value={vaccForm.price} onChange={(e) => setVaccForm({ ...vaccForm, price: e.target.value })} dir="ltr" /></Field>
            </div>
            <button className="btn" disabled={busy}>تسجيل</button>
          </form>
        </Modal>
      )}
      {modal === 'deworm' && (
        <Modal title={`جرعة طرد ديدان لـ${pet.name}`} onClose={() => setModal('')}>
          <DewormForm busy={busy} onSave={(body) =>
            act(() => api(`/api/pets/${id}/dewormings`, { method: 'POST', body }), 'سُجّلت الجرعة')} />
        </Modal>
      )}
      {modal === 'card' && card && (
        <Modal title="بطاقة التطعيم" onClose={() => setModal('')}>
          <div className="print-area">
            <div className="clinic-name">{card.clinic.name}</div>
            <div>{speciesIcon(card.pet.species)} {card.pet.name} · {card.pet.speciesAr} · المالك: {card.pet.ownerName}</div>
            <img src={card.qr} alt="QR بطاقة التطعيم" />
            <div className="code" dir="ltr">{card.pet.code}</div>
            <div className="muted">بوابة المالك: <span dir="ltr">{card.portalPath}</span> — الدخول برقم الهاتف وكود الحيوان</div>
            {card.vaccinations.length > 0 && (
              <table><thead><tr><th>التطعيم</th><th>التاريخ</th><th>القادم</th></tr></thead>
                <tbody>{card.vaccinations.map((v: Any) => (
                  <tr key={v.id}><td>{v.vaccine_name}</td><td dir="ltr">{v.given_date}</td><td dir="ltr">{v.next_due_date ?? '—'}</td></tr>
                ))}</tbody></table>
            )}
          </div>
          <button className="btn no-print" style={{ marginTop: '.8rem' }} onClick={() => window.print()}>🖨️ طباعة</button>
        </Modal>
      )}
    </>
  );
}

function DewormForm({ onSave, busy }: { onSave: (body: Any) => void; busy: boolean }) {
  const [f, setF] = useState({ givenDate: todayStr(), product: '', notes: '' });
  return (
    <form style={{ display: 'grid', gap: '.8rem' }}
      onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <Field label="تاريخ الإعطاء"><input type="date" value={f.givenDate} onChange={(e) => setF({ ...f, givenDate: e.target.value })} /></Field>
      <Field label="المنتج"><input value={f.product} onChange={(e) => setF({ ...f, product: e.target.value })} placeholder="اسم منتج طرد الديدان" /></Field>
      <Field label="ملاحظات"><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <button className="btn" disabled={busy}>تسجيل</button>
    </form>
  );
}

function Owners({ clinic, openPet }: { clinic: Any; openPet: (id: number) => void }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [modal, setModal] = useState<'' | 'new' | 'detail'>('');
  const [detail, setDetail] = useState<Any>(null);
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useLoad(`/api/owners?q=${encodeURIComponent(q)}`, [q]);
  void clinic;
  const create = async (body: Any) => {
    setBusy(true);
    try { await api('/api/owners', { method: 'POST', body }); toast('أُضيف المالك'); setModal(''); reload(); }
    catch (e) { errToast(toast)(e); } finally { setBusy(false); }
  };
  const show = async (id: number) => {
    try { setDetail(await api(`/api/owners/${id}`)); setModal('detail'); }
    catch (e) { errToast(toast)(e); }
  };
  return (
    <>
      <div className="page-head"><h1>👥 الملّاك</h1>
        <button className="btn" onClick={() => setModal('new')}>+ مالك جديد</button></div>
      <div className="toolbar">
        <input placeholder="ابحث بالاسم أو الهاتف…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {loading ? <Spinner /> : error ? <ErrorState text={error} retry={reload} />
        : data.owners.length === 0 ? <Empty text="لا ملّاك بعد" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>المالك</th><th>الهاتف</th><th>البريد</th><th>الحيوانات</th><th></th></tr></thead>
            <tbody>
              {data.owners.map((o: Any) => (
                <tr key={o.id}>
                  <td>{o.name}</td><td dir="ltr">{o.phone}</td><td dir="ltr">{o.email || '—'}</td>
                  <td>{o.pet_count}</td>
                  <td><button className="btn ghost small" onClick={() => show(o.id)}>عرض</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      {modal === 'new' && (
        <Modal title="مالك جديد" onClose={() => setModal('')}>
          <OwnerForm busy={busy} onSave={create} />
        </Modal>
      )}
      {modal === 'detail' && detail && (
        <Modal title={detail.owner.name} onClose={() => setModal('')}>
          <p className="muted" dir="ltr">{detail.owner.phone}{detail.owner.email ? ` · ${detail.owner.email}` : ''}</p>
          <h3>حيواناته</h3>
          {detail.pets.length === 0 ? <Empty text="لا حيوانات مسجلة" /> : (
            <table><tbody>
              {detail.pets.map((p: Any) => (
                <tr key={p.id}>
                  <td><a href="#" onClick={(e) => { e.preventDefault(); setModal(''); openPet(p.id); }}>
                    {speciesIcon(p.species)} {p.name}</a> <span className="muted" dir="ltr">{p.code}</span></td>
                  <td>{p.ageLabel}</td>
                  <td>{p.vaccinesOverdue ? <Badge status="overdue" label={`${p.vaccinesOverdue} تطعيم متأخر`} /> : <Badge status="upcoming" label="تطعيمات محدّثة" />}</td>
                </tr>
              ))}
            </tbody></table>
          )}
          <h3 style={{ marginTop: '1rem' }}>أحدث الزيارات</h3>
          {detail.visits.length === 0 ? <Empty text="لا زيارات" /> : (
            <table><tbody>
              {detail.visits.slice(0, 6).map((v: Any) => (
                <tr key={v.id}><td dir="ltr">{v.visit_date}</td><td>{v.pet_name}</td><td>{v.reason}</td></tr>
              ))}
            </tbody></table>
          )}
        </Modal>
      )}
    </>
  );
}

function OwnerForm({ onSave, busy }: { onSave: (body: Any) => void; busy: boolean }) {
  const [f, setF] = useState({ name: '', phone: '', email: '', address: '', notes: '' });
  const set = (k: string) => (e: Any) => setF({ ...f, [k]: e.target.value });
  return (
    <form style={{ display: 'grid', gap: '.8rem' }} onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <Field label="الاسم"><input value={f.name} onChange={set('name')} required /></Field>
      <div className="form-grid">
        <Field label="الهاتف"><input value={f.phone} onChange={set('phone')} required dir="ltr" placeholder="0599…" /></Field>
        <Field label="البريد"><input type="email" value={f.email} onChange={set('email')} dir="ltr" /></Field>
      </div>
      <Field label="العنوان"><input value={f.address} onChange={set('address')} /></Field>
      <Field label="ملاحظات"><textarea value={f.notes} onChange={set('notes')} rows={2} /></Field>
      <button className="btn" disabled={busy}>حفظ</button>
    </form>
  );
}

function Visits({ clinic, openPet }: { clinic: Any; openPet: (id: number) => void }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [modal, setModal] = useState<'' | 'new' | 'detail'>('');
  const [detailId, setDetailId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useLoad(`/api/visits?q=${encodeURIComponent(q)}`, [q]);
  const petsLoad = useLoad('/api/pets');
  const create = async (body: Any) => {
    setBusy(true);
    try {
      const r = await api('/api/visits', { method: 'POST', body });
      toast('سُجّلت الزيارة'); setModal(''); reload();
      setDetailId(r.visit.id); setModal('detail');
    } catch (e) { errToast(toast)(e); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="page-head"><h1>🩺 الزيارات</h1>
        <button className="btn" onClick={() => setModal('new')}>+ زيارة جديدة</button></div>
      <div className="toolbar">
        <input placeholder="ابحث بالحيوان أو المالك أو السبب…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {loading ? <Spinner /> : error ? <ErrorState text={error} retry={reload} />
        : data.visits.length === 0 ? <Empty text="لا زيارات بعد" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>التاريخ</th><th>الحيوان</th><th>المالك</th><th>السبب</th><th>التقييم</th><th>الطبيب</th><th>الأجرة</th><th></th></tr></thead>
            <tbody>
              {data.visits.map((v: Any) => (
                <tr key={v.id}>
                  <td dir="ltr">{v.visit_date}</td>
                  <td><a href="#" onClick={(e) => { e.preventDefault(); openPet(v.pet_id); }}>
                    {speciesIcon(v.species)} {v.pet_name}</a></td>
                  <td>{v.owner_name}</td><td>{v.reason}</td><td>{v.assessment}</td>
                  <td>{v.vet_name}</td><td>{money(v.fee_minor, clinic.currency)}</td>
                  <td><button className="btn ghost small" onClick={() => { setDetailId(v.id); setModal('detail'); }}>تفاصيل + وصفة</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      {modal === 'new' && (
        <Modal title="زيارة جديدة (SOAP)" onClose={() => setModal('')}>
          {petsLoad.data?.pets?.length
            ? <VisitForm pets={petsLoad.data.pets} clinic={clinic} busy={busy} onSave={create} />
            : <Empty text="سجّل حيوانًا أولًا" />}
        </Modal>
      )}
      {modal === 'detail' && detailId && (
        <VisitDetail id={detailId} clinic={clinic} onClose={() => { setModal(''); reload(); }} />
      )}
    </>
  );
}

function VisitForm({ pets, clinic, onSave, busy }: { pets: Any[]; clinic: Any; onSave: (b: Any) => void; busy: boolean }) {
  const [f, setF] = useState({
    petId: pets[0]?.id ?? '', visitDate: todayStr(), vetName: '', reason: '',
    subjective: '', objective: '', assessment: '', plan: '', weightKg: '', tempC: '', fee: '',
  });
  const set = (k: string) => (e: Any) => setF({ ...f, [k]: e.target.value });
  const pet = pets.find((p) => p.id === Number(f.petId));
  return (
    <form style={{ display: 'grid', gap: '.8rem' }} onSubmit={(e) => {
      e.preventDefault();
      onSave({
        ...f, petId: Number(f.petId),
        weightKg: f.weightKg === '' ? null : Number(f.weightKg),
        tempC: f.tempC === '' ? null : Number(f.tempC),
        feeMinor: toMinor(f.fee),
      });
    }}>
      <Field label="الحيوان">
        <select value={f.petId} onChange={set('petId')} required>
          {pets.map((p) => <option key={p.id} value={p.id}>{speciesIcon(p.species)} {p.name} — {p.ownerName} ({p.code})</option>)}
        </select>
      </Field>
      {pet?.allergies && <div className="disclaimer">⚠️ حساسية {pet.name}: {pet.allergies}</div>}
      <div className="form-grid">
        <Field label="التاريخ"><input type="date" value={f.visitDate} onChange={set('visitDate')} /></Field>
        <Field label="الطبيب"><input value={f.vetName} onChange={set('vetName')} /></Field>
        <Field label="سبب الزيارة"><input value={f.reason} onChange={set('reason')} required /></Field>
        <Field label="الوزن (كغ)"><input type="number" step="0.1" min="0" value={f.weightKg} onChange={set('weightKg')} dir="ltr" /></Field>
        <Field label="الحرارة (°م)"><input type="number" step="0.1" value={f.tempC} onChange={set('tempC')} dir="ltr" /></Field>
        <Field label={`أجرة الكشف (${clinic.currency})`}><input type="number" step="0.01" min="0" value={f.fee} onChange={set('fee')} dir="ltr" /></Field>
      </div>
      <Field label="S — شكوى المالك"><textarea value={f.subjective} onChange={set('subjective')} rows={2} /></Field>
      <Field label="O — الفحص السريري"><textarea value={f.objective} onChange={set('objective')} rows={2} /></Field>
      <Field label="A — التقييم / التشخيص"><textarea value={f.assessment} onChange={set('assessment')} rows={2} /></Field>
      <Field label="P — الخطة"><textarea value={f.plan} onChange={set('plan')} rows={2} /></Field>
      <button className="btn" disabled={busy}>حفظ الزيارة</button>
    </form>
  );
}

function VisitDetail({ id, clinic, onClose }: { id: number; clinic: Any; onClose: () => void }) {
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(`/api/visits/${id}`);
  const formulary = useLoad('/api/formulary');
  const [busy, setBusy] = useState(false);
  const [rx, setRx] = useState({ drugKey: '', mgPerKg: '', durationDays: '7', price: '', instructions: '', vetVerified: false });
  const [preview, setPreview] = useState<Any>(null);
  const [previewErr, setPreviewErr] = useState('');
  if (loading) return <Modal title="الزيارة" onClose={onClose}><Spinner /></Modal>;
  if (error) return <Modal title="الزيارة" onClose={onClose}><ErrorState text={error} retry={reload} /></Modal>;
  const v = data.visit;
  const weightKg = v.weight_kg ?? v.pet_weight_kg;
  const doPreview = async () => {
    setPreviewErr(''); setPreview(null);
    try {
      const r = await api('/api/dosage/calculate', {
        method: 'POST',
        body: { drugKey: rx.drugKey, species: v.species, weightKg, mgPerKg: rx.mgPerKg === '' ? undefined : Number(rx.mgPerKg) },
      });
      setPreview(r.result);
    } catch (e) { setPreviewErr((e as Error).message); }
  };
  const addRx = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await api(`/api/visits/${id}/prescriptions`, {
        method: 'POST',
        body: {
          drugKey: rx.drugKey, mgPerKg: rx.mgPerKg === '' ? undefined : Number(rx.mgPerKg),
          durationDays: Number(rx.durationDays), priceMinor: toMinor(rx.price),
          instructions: rx.instructions, vetVerified: rx.vetVerified,
        },
      });
      toast('أُضيفت الوصفة');
      setRx({ ...rx, drugKey: '', mgPerKg: '', price: '', instructions: '', vetVerified: false });
      setPreview(null); reload();
    } catch (err) { errToast(toast)(err); } finally { setBusy(false); }
  };
  return (
    <Modal title={`${speciesIcon(v.species)} ${v.pet_name} — ${v.visit_date}`} onClose={onClose}>
      <p className="muted">{v.owner_name} · {v.vet_name || '—'} · الوزن: {weightKg ?? '—'} كغ
        {v.temp_c ? ` · الحرارة: ${v.temp_c}°م` : ''}</p>
      {v.allergies && <div className="disclaimer" style={{ marginBottom: '.8rem' }}>⚠️ حساسية: {v.allergies}</div>}
      <table><tbody>
        <tr><th style={{ width: '30%' }}>السبب</th><td>{v.reason}</td></tr>
        <tr><th>S — الشكوى</th><td>{v.subjective || '—'}</td></tr>
        <tr><th>O — الفحص</th><td>{v.objective || '—'}</td></tr>
        <tr><th>A — التقييم</th><td>{v.assessment || '—'}</td></tr>
        <tr><th>P — الخطة</th><td>{v.plan || '—'}</td></tr>
      </tbody></table>

      <h3 style={{ marginTop: '1rem' }}>💊 الوصفات وتكلفة الخطة</h3>
      {data.prescriptions.length === 0 ? <Empty text="لا وصفات بعد" /> : (
        <table><tbody>
          {data.prescriptions.map((p: Any) => (
            <tr key={p.id}>
              <td>{p.drug_name}<div className="muted">{p.frequency} · {p.duration_days} يوم · {p.route}</div></td>
              <td dir="ltr">{p.dose_mg} mg</td>
              <td>{money(p.price_minor, clinic.currency)}</td>
              <td><button className="btn danger small" onClick={async () => {
                await api(`/api/prescriptions/${p.id}`, { method: 'DELETE' }); reload();
              }}>حذف</button></td>
            </tr>
          ))}
          <tr><th>الإجمالي (كشف + أدوية)</th><td></td><th>{money(data.cost.totalMinor, clinic.currency)}</th><td></td></tr>
        </tbody></table>
      )}

      <h3 style={{ marginTop: '1rem' }}>إضافة وصفة بحساب الجرعة</h3>
      <div className="disclaimer" style={{ marginBottom: '.8rem' }}>{data.disclaimerAr}</div>
      <form onSubmit={addRx} style={{ display: 'grid', gap: '.8rem' }}>
        <Field label="الدواء (من الدليل المختصر)">
          <select value={rx.drugKey} onChange={(e) => { setRx({ ...rx, drugKey: e.target.value }); setPreview(null); setPreviewErr(''); }} required>
            <option value="">اختر…</option>
            {(formulary.data?.drugs ?? []).map((d: Any) => (
              <option key={d.key} value={d.key}>
                {d.nameAr} ({d.nameEn}){d.contraindicated.includes(v.species) ? ' ⛔ ممنوع لهذا النوع' : ''}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-grid">
          <Field label="ملغ/كغ (فارغ = منتصف النطاق)">
            <input type="number" step="0.01" min="0" value={rx.mgPerKg} dir="ltr"
              onChange={(e) => setRx({ ...rx, mgPerKg: e.target.value })} />
          </Field>
          <Field label="المدة (أيام)"><input type="number" min="0" value={rx.durationDays} dir="ltr"
            onChange={(e) => setRx({ ...rx, durationDays: e.target.value })} /></Field>
          <Field label={`السعر (${clinic.currency})`}><input type="number" step="0.01" min="0" value={rx.price} dir="ltr"
            onChange={(e) => setRx({ ...rx, price: e.target.value })} /></Field>
        </div>
        <Field label="تعليمات للمالك"><input value={rx.instructions}
          onChange={(e) => setRx({ ...rx, instructions: e.target.value })} placeholder="مع الطعام، أوقف وراجع عند…" /></Field>
        <div className="row-actions">
          <button type="button" className="btn ghost" disabled={!rx.drugKey || !weightKg} onClick={doPreview}>
            احسب الجرعة لوزن {weightKg ?? '—'} كغ
          </button>
        </div>
        {previewErr && <div className="dose-blocked">{previewErr}</div>}
        {preview && (
          <div className="dose-result">
            <div className="big" dir="ltr">{preview.doseMg} mg</div>
            <div>النطاق المرجعي: <span dir="ltr">{preview.minMgPerKg}–{preview.maxMgPerKg} mg/kg</span>
              {' '}({preview.lowMg}–{preview.highMg} ملغ لهذا الوزن) · {preview.drug.frequencyAr} · {preview.drug.routeAr}</div>
            {preview.warnings.map((w: string, i: number) => <div key={i}>⚠️ {w}</div>)}
          </div>
        )}
        <label style={{ display: 'flex', gap: '.5rem', alignItems: 'flex-start' }}>
          <input type="checkbox" checked={rx.vetVerified} style={{ width: 'auto', marginTop: '.3rem' }}
            onChange={(e) => setRx({ ...rx, vetVerified: e.target.checked })} />
          <span>أؤكد أنا الطبيب المعالج أنني تحققت من هذه الجرعة وموانعها من مرجع حديث ووفق حالة الحيوان.</span>
        </label>
        <button className="btn" disabled={busy || !rx.vetVerified}>إضافة الوصفة</button>
      </form>
    </Modal>
  );
}

function Dosage() {
  const formulary = useLoad('/api/formulary');
  const [f, setF] = useState({ drugKey: '', species: 'dog', weightKg: '', mgPerKg: '' });
  const [result, setResult] = useState<Any>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const calc = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(''); setResult(null);
    try {
      const r = await api('/api/dosage/calculate', {
        method: 'POST',
        body: { drugKey: f.drugKey, species: f.species, weightKg: Number(f.weightKg), mgPerKg: f.mgPerKg === '' ? undefined : Number(f.mgPerKg) },
      });
      setResult(r.result);
    } catch (ex) { setErr((ex as Error).message); } finally { setBusy(false); }
  };
  const drugs: Any[] = formulary.data?.drugs ?? [];
  return (
    <>
      <div className="page-head"><h1>💊 حاسبة الجرعات بالوزن</h1></div>
      <div className="disclaimer" style={{ marginBottom: '1rem' }}>
        {formulary.data?.disclaimerAr ?? 'تنبيه سلامة: مرجع مختصر وغير شامل — يجب على الطبيب البيطري المعالج التحقق من كل جرعة قبل الإعطاء.'}
      </div>
      <div className="grid2">
        <form className="card" onSubmit={calc} style={{ display: 'grid', gap: '.8rem', alignContent: 'start' }}>
          <Field label="الدواء">
            <select value={f.drugKey} onChange={(e) => setF({ ...f, drugKey: e.target.value })} required>
              <option value="">اختر…</option>
              {drugs.map((d) => <option key={d.key} value={d.key}>{d.nameAr} ({d.nameEn}) — {d.categoryAr}</option>)}
            </select>
          </Field>
          <div className="form-grid">
            <Field label="النوع">
              <select value={f.species} onChange={(e) => setF({ ...f, species: e.target.value })}>
                {SPECIES_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="الوزن (كغ)"><input type="number" step="0.1" min="0" required value={f.weightKg} dir="ltr"
              onChange={(e) => setF({ ...f, weightKg: e.target.value })} /></Field>
            <Field label="ملغ/كغ (اختياري)"><input type="number" step="0.01" min="0" value={f.mgPerKg} dir="ltr"
              onChange={(e) => setF({ ...f, mgPerKg: e.target.value })} placeholder="منتصف النطاق" /></Field>
          </div>
          <button className="btn" disabled={busy}>احسب</button>
          {err && <div className="dose-blocked">{err}</div>}
          {result && (
            <div className="dose-result">
              <div className="muted">{result.drug.nameAr} لـ{STATUS_LABEL[result.species]} بوزن {result.weightKg} كغ</div>
              <div className="big" dir="ltr">{result.doseMg} mg</div>
              <div>عند <span dir="ltr">{result.chosenMgPerKg} mg/kg</span> · النطاق المرجعي{' '}
                <span dir="ltr">{result.minMgPerKg}–{result.maxMgPerKg} mg/kg</span>{' '}
                ({result.lowMg}–{result.highMg} ملغ) · حد أقصى للجرعة {result.maxTotalMg} ملغ
                {result.capped ? ' · ⚠️ طُبّق الحد الأقصى' : ''}</div>
              <div>{result.drug.frequencyAr} · {result.drug.routeAr}</div>
              {result.warnings.map((w: string, i: number) => <div key={i}>⚠️ {w}</div>)}
            </div>
          )}
        </form>
        <div className="card">
          <h3>الدليل المختصر ({drugs.length} دواء)</h3>
          {formulary.loading ? <Spinner /> : (
            <table><thead><tr><th>الدواء</th><th>كلب ملغ/كغ</th><th>قط ملغ/كغ</th><th>تنبيهات</th></tr></thead>
              <tbody>
                {drugs.map((d) => (
                  <tr key={d.key}>
                    <td>{d.nameAr}<div className="muted" dir="ltr">{d.nameEn}</div></td>
                    <td dir="ltr">{d.contraindicated.includes('dog') ? '⛔' : d.dosing.dog ? `${d.dosing.dog.minMgPerKg}–${d.dosing.dog.maxMgPerKg}` : '—'}</td>
                    <td dir="ltr">{d.contraindicated.includes('cat') ? '⛔ ممنوع' : d.dosing.cat ? `${d.dosing.cat.minMgPerKg}–${d.dosing.cat.maxMgPerKg}` : '—'}</td>
                    <td className="muted">{d.cautionsAr}</td>
                  </tr>
                ))}
              </tbody></table>
          )}
        </div>
      </div>
    </>
  );
}

function VaccinesDue({ clinic, openPet }: { clinic: Any; openPet: (id: number) => void }) {
  const toast = useToast();
  const { data, error, loading, reload } = useLoad('/api/vaccines/due');
  const [busy, setBusy] = useState(false);
  void clinic;
  const remind = async () => {
    setBusy(true);
    try {
      const r = await api('/api/vaccines/remind', { method: 'POST', body: {} });
      toast(`سُجّل ${r.logged} تذكيرًا في سجل الإشعارات (لا إرسال فعلي)`);
    } catch (e) { errToast(toast)(e); } finally { setBusy(false); }
  };
  if (loading) return <Spinner />;
  if (error) return <ErrorState text={error} retry={reload} />;
  return (
    <>
      <div className="page-head"><h1>💉 التطعيمات وطرد الديدان المستحقة</h1>
        <div className="row-actions">
          <button className="btn ghost" onClick={() => downloadCsv('/api/reports/vaccines-due.csv', 'baytara-vaccines-due.csv').catch(errToast(toast))}>
            ⬇️ CSV
          </button>
          <button className="btn" disabled={busy} onClick={remind}>📝 تسجيل تذكيرات في السجل</button>
        </div>
      </div>
      <p className="muted">التذكيرات تُسجَّل في سجل الإشعارات فقط (log-only) — لا تُرسل رسائل فعلية ما لم يُربط مزوّد واتساب/SMS.</p>
      <h2 style={{ margin: '1rem 0 .6rem' }}>تطعيمات ({data.vaccines.length})</h2>
      {data.vaccines.length === 0 ? <Empty text="لا تطعيمات مستحقة 🎉" /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>الحيوان</th><th>المالك</th><th>التطعيم</th><th>الجرعة</th><th>الموعد</th><th>الحالة</th></tr></thead>
          <tbody>
            {data.vaccines.map((v: Any, i: number) => (
              <tr key={i}>
                <td><a href="#" onClick={(e) => { e.preventDefault(); openPet(v.petId); }}>
                  {speciesIcon(v.species)} {v.petName}</a> <span className="muted" dir="ltr">{v.petCode}</span></td>
                <td>{v.ownerName}<div className="muted" dir="ltr">{v.ownerPhone}</div></td>
                <td>{v.nameAr}{v.core ? ' ⭐' : ''}</td>
                <td>{v.nextDoseLabelAr}</td>
                <td dir="ltr">{v.dueDate}</td>
                <td><Badge status={v.status} />
                  <div className="muted">{v.daysUntilDue < 0 ? `متأخر ${-v.daysUntilDue} يوم` : `بعد ${v.daysUntilDue} يوم`}</div></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <h2 style={{ margin: '1.4rem 0 .6rem' }}>طرد ديدان ({data.deworms.length})</h2>
      {data.deworms.length === 0 ? <Empty text="لا جرعات طرد ديدان مستحقة" /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>الحيوان</th><th>المالك</th><th>الموعد</th><th>الحالة</th></tr></thead>
          <tbody>
            {data.deworms.map((d: Any, i: number) => (
              <tr key={i}>
                <td><a href="#" onClick={(e) => { e.preventDefault(); openPet(d.petId); }}>
                  {speciesIcon(d.species)} {d.petName}</a></td>
                <td>{d.ownerName}<div className="muted" dir="ltr">{d.ownerPhone}</div></td>
                <td dir="ltr">{d.nextDue}</td>
                <td><Badge status={d.status} /></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </>
  );
}

function Boarding({ clinic }: { clinic: Any }) {
  const toast = useToast();
  const { data, error, loading, reload } = useLoad('/api/boarding');
  const petsLoad = useLoad('/api/pets');
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ petId: '', checkIn: todayStr(), checkOut: '', size: '', feedingNotes: '', notes: '', extrasText: '' });
  const set = (k: string) => (e: Any) => setF({ ...f, [k]: e.target.value });
  const pets: Any[] = petsLoad.data?.pets ?? [];
  const pet = pets.find((p) => p.id === Number(f.petId));
  const nights = f.checkIn && f.checkOut
    ? Math.round((Date.parse(f.checkOut) - Date.parse(f.checkIn)) / 86400000) : 0;
  const rates = data?.rates ?? { smallMinor: clinic.boardingSmallMinor, mediumMinor: clinic.boardingMediumMinor, largeMinor: clinic.boardingLargeMinor };
  const sizeGuess = f.size || (pet?.weight_kg ? (pet.weight_kg <= 10 ? 'small' : pet.weight_kg <= 25 ? 'medium' : 'large') : 'medium');
  const nightly = sizeGuess === 'small' ? rates.smallMinor : sizeGuess === 'medium' ? rates.mediumMinor : rates.largeMinor;
  const create = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    const extras = f.extrasText.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const [name, price] = l.split(':');
      return { name: (name ?? '').trim(), priceMinor: toMinor(price ?? '0'), qty: 1 };
    });
    try {
      const r = await api('/api/boarding', {
        method: 'POST',
        body: { petId: Number(f.petId), checkIn: f.checkIn, checkOut: f.checkOut, size: f.size || undefined, feedingNotes: f.feedingNotes, notes: f.notes, extras },
      });
      toast(`حُجزت الإقامة: ${r.price.nights} ليلة بـ${money(r.price.totalMinor, clinic.currency)}`);
      setShowNew(false); reload();
    } catch (ex) { errToast(toast)(ex); } finally { setBusy(false); }
  };
  const setStatus = async (id: number, status: string) => {
    try { await api(`/api/boarding/${id}`, { method: 'PATCH', body: { status } }); reload(); }
    catch (e) { errToast(toast)(e); }
  };
  if (loading) return <Spinner />;
  if (error) return <ErrorState text={error} retry={reload} />;
  return (
    <>
      <div className="page-head"><h1>🏠 الفندقة (الإقامة)</h1>
        <button className="btn" onClick={() => setShowNew(true)}>+ حجز إقامة</button></div>
      <div className="grid" style={{ marginBottom: '1rem' }}>
        <Stat label="السعة" value={data.capacity} hint="مكان إقامة" />
        <Stat label="النزلاء اليوم" value={data.inHouseToday} hint={`إشغال ${data.occupancyPct}%`} />
        <Stat label="سعر الليلة صغير/متوسط/كبير"
          value={`${money(rates.smallMinor, clinic.currency)} / ${money(rates.mediumMinor, clinic.currency)} / ${money(rates.largeMinor, clinic.currency)}`} />
      </div>
      <div className="progress" style={{ marginBottom: '1rem' }}><div style={{ width: `${data.occupancyPct}%` }} /></div>
      {data.boarding.length === 0 ? <Empty text="لا حجوزات إقامة بعد" /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>الحيوان</th><th>المالك</th><th>الوصول ← المغادرة</th><th>ليالٍ</th><th>الحجم</th><th>الإجمالي</th><th>الحالة</th><th></th></tr></thead>
          <tbody>
            {data.boarding.map((b: Any) => (
              <tr key={b.id}>
                <td>{speciesIcon(b.species)} {b.pet_name}
                  {b.feeding_notes && <div className="muted">🍽️ {b.feeding_notes}</div>}
                  {b.extras?.length > 0 && <div className="muted">+ {b.extras.map((x: Any) => x.name).join('، ')}</div>}</td>
                <td>{b.owner_name}<div className="muted" dir="ltr">{b.owner_phone}</div></td>
                <td dir="ltr">{b.check_in} ← {b.check_out}</td>
                <td>{b.nights}</td>
                <td>{STATUS_LABEL[b.size] ?? b.size}</td>
                <td>{money(b.total_minor, clinic.currency)}</td>
                <td><Badge status={b.status} /></td>
                <td><div className="row-actions">
                  {b.status === 'booked' && <button className="btn small" onClick={() => setStatus(b.id, 'checked_in')}>استلام</button>}
                  {b.status === 'checked_in' && <button className="btn small" onClick={() => setStatus(b.id, 'checked_out')}>تسليم</button>}
                  {(b.status === 'booked' || b.status === 'checked_in') &&
                    <button className="btn danger small" onClick={() => setStatus(b.id, 'cancelled')}>إلغاء</button>}
                </div></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {showNew && (
        <Modal title="حجز إقامة" onClose={() => setShowNew(false)}>
          <form onSubmit={create} style={{ display: 'grid', gap: '.8rem' }}>
            <Field label="الحيوان">
              <select value={f.petId} onChange={set('petId')} required>
                <option value="">اختر…</option>
                {pets.map((p) => <option key={p.id} value={p.id}>
                  {speciesIcon(p.species)} {p.name} — {p.ownerName}{p.weight_kg ? ` (${p.weight_kg} كغ)` : ''}</option>)}
              </select>
            </Field>
            <div className="form-grid">
              <Field label="الوصول"><input type="date" value={f.checkIn} onChange={set('checkIn')} required /></Field>
              <Field label="المغادرة"><input type="date" value={f.checkOut} onChange={set('checkOut')} required /></Field>
              <Field label="الحجم (فارغ = من الوزن)">
                <select value={f.size} onChange={set('size')}>
                  <option value="">تلقائي من الوزن</option>
                  <option value="small">صغير ≤10 كغ</option>
                  <option value="medium">متوسط ≤25 كغ</option>
                  <option value="large">كبير &gt;25 كغ</option>
                </select>
              </Field>
            </div>
            {nights > 0 && <p className="muted">تقدير: {nights} ليلة × {money(nightly, clinic.currency)}
              {' '}= <b>{money(nights * nightly, clinic.currency)}</b> قبل الإضافات (يُتحقق من السعة عند الحفظ)</p>}
            <Field label="إضافات (سطر لكل إضافة: الاسم:السعر)">
              <textarea value={f.extrasText} onChange={set('extrasText')} rows={2} placeholder={'حمّام:30\nمشي إضافي:10'} />
            </Field>
            <Field label="ملاحظات التغذية"><input value={f.feedingNotes} onChange={set('feedingNotes')} /></Field>
            <Field label="ملاحظات"><input value={f.notes} onChange={set('notes')} /></Field>
            <button className="btn" disabled={busy}>تأكيد الحجز</button>
          </form>
        </Modal>
      )}
    </>
  );
}

function Inventory({ clinic }: { clinic: Any }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('');
  const [modal, setModal] = useState<'' | 'new'>('');
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useLoad(
    `/api/inventory?q=${encodeURIComponent(q)}${filter ? `&filter=${filter}` : ''}`, [q, filter]);
  const create = async (body: Any) => {
    setBusy(true);
    try { await api('/api/inventory', { method: 'POST', body }); toast('أُضيف الصنف'); setModal(''); reload(); }
    catch (e) { errToast(toast)(e); } finally { setBusy(false); }
  };
  const adjust = async (item: Any) => {
    const v = window.prompt(`تعديل مخزون «${item.name}» (الحالي ${item.stock_qty} ${item.unit})\n+ استلام / − صرف:`, '');
    if (!v) return;
    try {
      const r = await api(`/api/inventory/${item.id}/adjust`, { method: 'POST', body: { delta: Number(v) } });
      toast(`أصبح المخزون ${r.item.stock_qty} ${item.unit}`); reload();
    } catch (e) { errToast(toast)(e); }
  };
  return (
    <>
      <div className="page-head"><h1>📦 المخزون</h1>
        <button className="btn" onClick={() => setModal('new')}>+ صنف جديد</button></div>
      <div className="toolbar">
        <input placeholder="ابحث عن صنف…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">كل الأصناف</option>
          <option value="low">المنخفض/النافد فقط</option>
        </select>
      </div>
      {loading ? <Spinner /> : error ? <ErrorState text={error} retry={reload} />
        : data.items.length === 0 ? <Empty text="لا أصناف مطابقة" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>الصنف</th><th>الفئة</th><th>المخزون</th><th>حد الطلب</th><th>الحالة</th><th>الصلاحية</th><th>السعر</th><th></th></tr></thead>
            <tbody>
              {data.items.map((i: Any) => (
                <tr key={i.id}>
                  <td>{i.name}</td>
                  <td>{STATUS_LABEL[i.category] ?? i.category}</td>
                  <td>{i.stock_qty} {i.unit}</td>
                  <td>{i.reorder_level}</td>
                  <td><Badge status={i.stockStatus} /></td>
                  <td>{i.expiry_date
                    ? <><span dir="ltr">{i.expiry_date}</span>{' '}
                      {i.expiryStatus !== 'ok' && <Badge status={i.expiryStatus} />}</>
                    : '—'}</td>
                  <td>{money(i.price_minor, clinic.currency)}</td>
                  <td><div className="row-actions">
                    <button className="btn ghost small" onClick={() => adjust(i)}>تعديل ±</button>
                    <button className="btn danger small" onClick={async () => {
                      await api(`/api/inventory/${i.id}`, { method: 'DELETE' }); reload();
                    }}>إيقاف</button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      {modal === 'new' && (
        <Modal title="صنف مخزون جديد" onClose={() => setModal('')}>
          <InventoryForm clinic={clinic} busy={busy} onSave={create} />
        </Modal>
      )}
    </>
  );
}

function InventoryForm({ clinic, onSave, busy }: { clinic: Any; onSave: (b: Any) => void; busy: boolean }) {
  const [f, setF] = useState({ name: '', category: 'med', unit: 'حبة', stockQty: '', reorderLevel: '5', price: '', expiryDate: '' });
  const set = (k: string) => (e: Any) => setF({ ...f, [k]: e.target.value });
  return (
    <form style={{ display: 'grid', gap: '.8rem' }} onSubmit={(e) => {
      e.preventDefault();
      onSave({ ...f, stockQty: Number(f.stockQty) || 0, reorderLevel: Number(f.reorderLevel) || 0, priceMinor: toMinor(f.price), expiryDate: f.expiryDate || null });
    }}>
      <Field label="الاسم"><input value={f.name} onChange={set('name')} required /></Field>
      <div className="form-grid">
        <Field label="الفئة">
          <select value={f.category} onChange={set('category')}>
            <option value="med">دواء</option><option value="food">طعام</option><option value="supply">مستلزمات</option>
          </select>
        </Field>
        <Field label="الوحدة"><input value={f.unit} onChange={set('unit')} /></Field>
        <Field label="الكمية"><input type="number" step="0.5" min="0" value={f.stockQty} onChange={set('stockQty')} dir="ltr" /></Field>
        <Field label="حد إعادة الطلب"><input type="number" step="0.5" min="0" value={f.reorderLevel} onChange={set('reorderLevel')} dir="ltr" /></Field>
        <Field label={`السعر (${clinic.currency})`}><input type="number" step="0.01" min="0" value={f.price} onChange={set('price')} dir="ltr" /></Field>
        <Field label="انتهاء الصلاحية"><input type="date" value={f.expiryDate} onChange={set('expiryDate')} /></Field>
      </div>
      <button className="btn" disabled={busy}>حفظ</button>
    </form>
  );
}

function Reports({ clinic }: { clinic: Any }) {
  const toast = useToast();
  const notifs = useLoad('/api/notifications');
  const audit = useLoad('/api/audit');
  const dl = (name: string) => downloadCsv(`/api/reports/${name}.csv`, `baytara-${name}.csv`).catch(errToast(toast));
  void clinic;
  return (
    <>
      <div className="page-head"><h1>📊 التقارير</h1></div>
      <div className="grid" style={{ marginBottom: '1rem' }}>
        {[
          ['pets', '🐾 الحيوانات', 'كل المرضى مع حالة التطعيم وطرد الديدان'],
          ['visits', '🩺 الزيارات', 'سجل الزيارات والتقييم والخطة والأجور'],
          ['vaccines-due', '💉 المستحقات', 'تطعيمات وطرد ديدان مستحق/متأخر مع هواتف الملّاك'],
          ['boarding', '🏠 الفندقة', 'حجوزات الإقامة وإجمالياتها'],
          ['inventory', '📦 المخزون', 'الأصناف والحالة والصلاحية'],
        ].map(([name, title, hint]) => (
          <div className="card" key={name}>
            <h3>{title}</h3><p className="muted">{hint}</p>
            <button className="btn" onClick={() => dl(name)}>⬇️ تنزيل CSV</button>
          </div>
        ))}
      </div>
      <p className="muted">ملفات CSV بترميز UTF-8 مع BOM لعرض العربية صحيحة في Excel. المبالغ في التقارير بوحدات صغرى (أغورة/قرش) كما تُخزَّن.</p>
      <div className="grid2">
        <div className="card">
          <h3>📝 سجل الإشعارات (log-only)</h3>
          {notifs.loading ? <Spinner /> : notifs.data?.notifications?.length === 0
            ? <Empty text="لا إشعارات مسجلة" /> : (
              <table><tbody>
                {notifs.data.notifications.slice(0, 15).map((n: Any) => (
                  <tr key={n.id}>
                    <td>{n.body}<div className="muted">{n.template} · {n.recipient || 'داخلي'} · {String(n.created_at).slice(0, 16)}</div></td>
                    <td><Badge status="due" label="مسجّل فقط" /></td>
                  </tr>
                ))}
              </tbody></table>
            )}
        </div>
        <div className="card">
          <h3>🧾 سجل التدقيق</h3>
          {audit.loading ? <Spinner /> : audit.data?.audit?.length === 0
            ? <Empty text="لا إجراءات مسجلة" /> : (
              <table><tbody>
                {audit.data.audit.slice(0, 15).map((a: Any) => (
                  <tr key={a.id}>
                    <td dir="ltr">{a.action}</td>
                    <td>{a.detail}</td>
                    <td className="muted" dir="ltr">{String(a.created_at).slice(0, 16)}</td>
                  </tr>
                ))}
              </tbody></table>
            )}
        </div>
      </div>
    </>
  );
}

function Settings({ clinic, reloadMe }: { clinic: Any; reloadMe: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    name: clinic.name, slug: clinic.slug, city: clinic.city, currency: clinic.currency,
    phone: clinic.phone, address: clinic.address,
    boardingCapacity: clinic.boardingCapacity,
    boardingSmall: clinic.boardingSmallMinor / 100, boardingMedium: clinic.boardingMediumMinor / 100,
    boardingLarge: clinic.boardingLargeMinor / 100,
    vaccineReminderDays: clinic.vaccineReminderDays, dewormIntervalDays: clinic.dewormIntervalDays,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: Any) => setF({ ...f, [k]: e.target.value });
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await api('/api/clinic', {
        method: 'PATCH',
        body: {
          name: f.name, slug: f.slug, city: f.city, currency: f.currency, phone: f.phone, address: f.address,
          boardingCapacity: Number(f.boardingCapacity),
          boardingSmallMinor: toMinor(String(f.boardingSmall)),
          boardingMediumMinor: toMinor(String(f.boardingMedium)),
          boardingLargeMinor: toMinor(String(f.boardingLarge)),
          vaccineReminderDays: Number(f.vaccineReminderDays),
          dewormIntervalDays: Number(f.dewormIntervalDays),
        },
      });
      toast('حُفظت إعدادات العيادة'); reloadMe();
    } catch (ex) { errToast(toast)(ex); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="page-head"><h1>⚙️ إعدادات العيادة</h1></div>
      <form className="card" onSubmit={save} style={{ display: 'grid', gap: '.9rem', maxWidth: 760 }}>
        <div className="form-grid">
          <Field label="اسم العيادة"><input value={f.name} onChange={set('name')} required /></Field>
          <Field label="رابط بوابة المالك (إنجليزي)"><input value={f.slug} onChange={set('slug')} dir="ltr" required /></Field>
          <Field label="المدينة"><input value={f.city} onChange={set('city')} /></Field>
          <Field label="العملة">
            <select value={f.currency} onChange={set('currency')}>
              <option value="ILS">شيكل ₪</option><option value="JOD">دينار أردني</option>
              <option value="EGP">جنيه مصري</option><option value="USD">دولار</option>
            </select>
          </Field>
          <Field label="هاتف العيادة"><input value={f.phone} onChange={set('phone')} dir="ltr" /></Field>
          <Field label="العنوان"><input value={f.address} onChange={set('address')} /></Field>
        </div>
        <p className="muted">بوابة المالك: <a href={`/owner/${f.slug}`} dir="ltr">/owner/{f.slug}</a> — الدخول برقم هاتف المالك وكود الحيوان.</p>
        <h3>🏠 الفندقة</h3>
        <div className="form-grid">
          <Field label="سعة الإقامة (أماكن)"><input type="number" min="0" value={f.boardingCapacity} onChange={set('boardingCapacity')} dir="ltr" /></Field>
          <Field label={`ليلة صغير (${f.currency})`}><input type="number" step="0.01" min="0" value={f.boardingSmall} onChange={set('boardingSmall')} dir="ltr" /></Field>
          <Field label={`ليلة متوسط (${f.currency})`}><input type="number" step="0.01" min="0" value={f.boardingMedium} onChange={set('boardingMedium')} dir="ltr" /></Field>
          <Field label={`ليلة كبير (${f.currency})`}><input type="number" step="0.01" min="0" value={f.boardingLarge} onChange={set('boardingLarge')} dir="ltr" /></Field>
        </div>
        <h3>💉 التذكيرات</h3>
        <div className="form-grid">
          <Field label="نافذة تذكير التطعيم (أيام)"><input type="number" min="0" max="90" value={f.vaccineReminderDays} onChange={set('vaccineReminderDays')} dir="ltr" /></Field>
          <Field label="فاصل طرد الديدان للبالغين (أيام)"><input type="number" min="7" max="365" value={f.dewormIntervalDays} onChange={set('dewormIntervalDays')} dir="ltr" /></Field>
        </div>
        <button className="btn" disabled={busy}>حفظ الإعدادات</button>
      </form>
    </>
  );
}
