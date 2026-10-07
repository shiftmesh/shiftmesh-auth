<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Local development

Install dependencies with `npm ci`. Start the app with `npm run dev` (port 3000). Check the app with `npm run lint` and `npm run build`.

Cloud Agent machines also start Docker, the local Supabase stack, and an HTTPS proxy, then write `.env.local`. Open http://127.0.0.1:3000 and sign in as `developer@shiftmesh.test` with password `local-dev-password`. That account is a local administrator of ShiftMesh Demo and exists only in the local database.

The app accepts only an https Supabase URL. Local API calls use `https://127.0.0.1:8443`. Set `NODE_EXTRA_CA_CERTS=/usr/local/share/shiftmesh-dev/local.crt` before `npm run dev` or `npm run build`, or server-side auth calls fail certificate checks. Do not commit `.env.local`.
