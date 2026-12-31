# Contributing to Baytara

Thanks for helping build Arabic-first veterinary clinic tooling.

## Ground rules

- **Never commit real clinic data.** No real owner/pet names, phone numbers,
  medical records, screenshots of real clinics, production databases, or
  `.env` files. Demo/seed data must be clearly fictional.
- **Clinical safety first.** Formulary changes need a cited authoritative
  source (label/WSAVA/standard formulary) in the PR description, conservative
  ranges, and explicit contraindications. Never weaken the dosage disclaimer,
  the contraindication hard-blocks, or the vet-verification requirement.
- Keep the domain engine (`server/src/domain.ts`) pure and dependency-free;
  new business rules belong there with unit tests.
- Money is always integer minor units. Every tenant query must be scoped by
  `clinic_id`.
- Notifications stay log-only unless a real WhatsApp/SMS provider integration
  is reviewed end-to-end — never claim a message was sent when it was only logged.
- Arabic-first UI: new strings in Arabic, RTL-safe layout, and update
  `README.ar.md` when features change.
- Pet medical data is sensitive: never log it, and never expose it in the
  owner portal to anyone but that pet's owner.

## Development

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
```

All three gates (typecheck, tests, build) must pass. Add tests for new domain
rules and API behavior, including tenant-isolation cases for new endpoints.

## Pull requests

Small, focused PRs with a clear description of the clinic problem being
solved. By contributing you agree your work is licensed under MIT.
