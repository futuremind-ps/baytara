# Security Policy

## Reporting a vulnerability

Please report security issues privately to the FutureMind Technologies
maintainers (open a minimal issue asking for a private channel — do not post
exploit details, credentials, or real clinic data publicly). We will
acknowledge, investigate, and credit reporters who wish to be named.

## Deployment hardening

- Set a long random `JWT_SECRET` in production; the built-in default is for
  local development only.
- Disable the fictional demo seed (`SEED_DEMO=0`) or change the demo password
  before exposing an instance.
- Serve behind HTTPS (reverse proxy) — tokens, owner phone numbers and portal
  codes must never travel over plain HTTP on the public internet.
- Back up the SQLite database file (`DB_PATH`) regularly; it contains owner
  contact details and pet medical records. Treat backups as sensitive data.
- Keep Node.js updated (≥22.5 required).

## Scope notes

Baytara stores owner contact details, pet medical records (visits,
prescriptions, vaccinations), boarding bookings and inventory. The public
owner portal requires both the owner's phone number and the pet code, returns
generic errors, is rate-limited, and never includes other owners' data. The
vaccine-card QR encodes the portal path and pet code — an identifier, not a
secret — so physical card handling still matters. Notifications are log-only;
no messages are sent by the software.

The dosage calculator is a curated reference aid, not a medical device and
not a substitute for clinical judgment; see the disclaimer in the README and
in the UI.
