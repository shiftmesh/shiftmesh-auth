# Security

ShiftMesh Auth is an **MVP prototype**. It is not a HIPAA-compliant production system.

## Protected health information (PHI)

During prototype development this repository **must never contain real PHI**.

- Use fictional patient names, member IDs, dates, and payer details only.
- Do not commit, paste, or request real clinical, insurance, or demographic data.
- Do not connect live EHR, payer, clearinghouse, or AI APIs in this phase.
- Do not commit secrets, credentials, or `.env.local`. Use `.env.example` as the only env template.

## Known dependency advisory (monitor)

`npm audit` may report **five high-severity** findings. They are **one development-only issue**, counted along this chain:

`eslint-config-next` → `@next/eslint-plugin-next` → `fast-glob` → `micromatch` → **`braces@3.0.3`**

- Advisory: [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) (CVE-2026-93687)
- Issue: stack-exhaustion DoS in `braces` ≤ 3.0.3 when given deeply nested brace patterns
- **`braces` is transitive** (not a direct dependency). Latest published `braces` is still 3.0.3; there is **no patched release** yet.
- **Next.js 16.3.8 runtime is not in this tree.** `npm audit --omit=dev` reports **zero** production vulnerabilities.
- **Do not run `npm audit fix --force`.** npm’s suggested fix downgrades `eslint-config-next` to 14.x (breaking vs Next 16).

**Monitor:** when `braces` > 3.0.3 ships recursion-depth guards, re-run `npm audit` and apply a non-breaking update. Until then, treat this as a known lint-toolchain advisory.
