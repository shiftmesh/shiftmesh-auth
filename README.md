# ShiftMesh Auth

AI-assisted Verification of Benefits (VOB) and Prior Authorization workflow platform for behavioral health organizations.

This repository is an **MVP prototype**. It is not a production healthcare system.

## Prototype constraints

- Use **fictional patient data only**. Never use or request real PHI.
- Do not add external healthcare APIs, AI APIs, or Supabase in this phase.
- Do not commit secrets, credentials, or `.env.local` files.
- Product screens beyond route placeholders are not built yet.

See [SECURITY.md](./SECURITY.md) for PHI rules and a known development-only `braces`/`eslint-config-next` advisory.

## Stack

- Next.js (App Router)
- React
- TypeScript
- Tailwind CSS

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Application navigation

1. Dashboard (`/`) — placeholder for the Authorization Command Center
2. Patients (`/patients`)
3. VOB (`/vob`)
4. Prior Authorizations (`/prior-authorizations`)
5. Action Queue (`/action-queue`)
6. Reports (`/reports`)
7. Settings (`/settings`)

The first product screen to build after this foundation is the **Authorization Command Center** on the dashboard route.
