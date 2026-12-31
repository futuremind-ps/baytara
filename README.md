# Baytara · بيطرة 🐾

**The Arabic-first veterinary clinic system.** Patients, owners, SOAP visits,
weight-based prescriptions, vaccination & deworming schedules, boarding with
real capacity, inventory-lite, and an owner portal with a QR vaccine card —
in Arabic first (RTL), built for clinics in Palestine and the region.

> ⚠️ **Clinical safety:** the built-in dosage calculator is a small, curated,
> **non-exhaustive** reference aid (15 common small-animal drugs). It is **not
> a substitute for clinical judgment**. The attending veterinarian must verify
> every dose, indication and contraindication against a current authoritative
> formulary and the individual patient. The UI says this prominently, species
> contraindications are hard-blocked (e.g. paracetamol/carprofen for cats),
> out-of-range requests are refused rather than clamped, and a prescription
> cannot be saved until the vet explicitly confirms they verified the dose.

## Features

- **Owners & pets** — Arabic-normalized search, species/breed/sex/birth date/
  weight/allergies/neutered, per-pet code (`BT-XXXXXX`), age & life-stage.
- **Visits (SOAP-lite)** — subjective/objective/assessment/plan, weight &
  temperature, exam fee, treatment-plan costing (fee + prescriptions).
- **Dosage calculator** — mg/kg ranges per species, per-dose max caps,
  contraindication hard-blocks, caution notes, disclaimer on every result.
  Prescriptions recompute the dose server-side from the pet's weight.
- **Vaccinations** — simplified WSAVA-style core schedule (DHPP/FVRCP + rabies;
  optional leptospirosis/bordetella/FeLV): puppy/kitten series at 8/12/16
  weeks, first booster +12 months, then 36-month core interval (annual for
  optionals). Due/overdue list with owner phone numbers.
- **Deworming** — age-based intervals (q2w to 12 weeks, monthly to 6 months,
  then a clinic-configurable adult interval, default quarterly).
- **Boarding (فندقة)** — capacity-checked bookings (half-open date overlap),
  per-night pricing by size (small ≤10kg / medium ≤25kg / large), extras,
  check-in/out lifecycle, feeding notes.
- **Inventory-lite** — meds/food/supplies, stock adjustments, reorder levels,
  low/out-of-stock and expiry alerts.
- **Owner portal** — `/owner/:slug`, login with owner phone + pet code:
  vaccine card with QR (printable), upcoming schedule, visit history,
  boarding requests. Generic errors + attempt throttling.
- **Dashboard & reports** — due vaccines, boarding occupancy, low stock,
  monthly revenue; CSV exports with UTF-8 BOM so Arabic renders in Excel.
- **Honest notifications** — reminders are written to a **log only**; no
  message is ever claimed sent. Audit log for staff actions.
- **Multi-tenant** — every row carries `clinic_id`; all queries are scoped by
  it (covered by isolation tests). Money is integer minor units everywhere.
- **PWA** — installable, RTL Arabic UI, fresh green/teal identity.

## Quick start

```bash
npm install
npm run dev          # API on :4000, web on :5173 (proxied)
```

Production:

```bash
npm run build
JWT_SECRET=$(openssl rand -hex 32) npm start   # serves API + client on :4000
# or: docker compose up --build
```

### Demo data (fictional)

On an empty database a fictional clinic **«عيادة الرفق البيطرية»** is seeded
(disable with `SEED_DEMO=0`):

- Staff login: `demo@baytara.app` / `demo1234`
- Owner portal: `/owner/rifq` — phone `0599111001`, pet code `BT-DEMO01` (لولو)
- 7 owners, 8 pets (dogs, cats, a rabbit), visits with prescriptions,
  due/overdue vaccines & deworming, boarding guests, low-stock inventory.

All names, pets, phones and amounts are invented for demonstration.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | HTTP port |
| `DB_PATH` | `data/baytara.db` | SQLite database file |
| `JWT_SECRET` | dev default | **Set a long random value in production** |
| `SEED_DEMO` | `1` | `0` disables the fictional demo seed |

## Architecture

- **Client:** React 19 + Vite + TypeScript (strict), Arabic-first RTL, PWA.
- **Server:** Express 4 + TypeScript, `node:sqlite` (WAL, foreign keys,
  versioned migrations), scrypt password hashing, HS256 JWT (no auth deps).
- **Domain engine:** `server/src/domain.ts` — pure and dependency-free:
  formulary & dosage rules, vaccine/deworming schedules, boarding capacity &
  pricing, treatment costing, stock status, Arabic normalization, CSV.
- **Tests:** `npm test` — domain unit tests + API integration tests
  (auth, CRUD, dosage blocks, capacity, portal, CSV, tenant isolation).

```bash
npm run typecheck && npm test && npm run build
```

## Limitations (honest list)

- The formulary is deliberately small and curated — dogs/cats only; other
  species return "no data" instead of guessing. Doses must be verified.
- The vaccine schedule is simplified; local law, product labels and risk
  assessment may require a different protocol. Your vet owns the protocol.
- No lab/imaging integration, no appointment calendar, no payment gateway,
  no real SMS/WhatsApp sending (log-only), single currency per clinic.
- Boarding capacity is a single pool (no per-kennel assignment).
- SQLite suits a single clinic server; it is not a hosted multi-region SaaS.

## License

MIT © FutureMind Technologies. See [README.ar.md](README.ar.md) for Arabic.
