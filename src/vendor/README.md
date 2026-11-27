# Vendored Firebase JS SDK — versions

Vendored 2026-11-22 from npm `firebase@12.5.0`, installed at
`~/workspace/e2e-denialdesk/node_modules/`. The app previously loaded the
same SDK from the gstatic CDN
(`https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js`,
`.../firebase-app-check.js`, `.../firebase-ai.js`); in headless Chrome on
this VM those CDN imports fail with `net::ERR_TUNNEL_CONNECTION_FAILED`,
so `src/app.js` never executed. Vendoring makes the app load with zero CDN
dependency at runtime. Do NOT bump: 13.x is a breaking major, deferred
until a live run proves 12.5.0.

## Versions (from each package's `package.json`)

| Package | Version | Source file |
|---|---|---|
| `@firebase/app` | 0.14.5 | `node_modules/@firebase/app/dist/esm/index.esm.js` |
| `@firebase/app-check` | 0.11.0 | `node_modules/@firebase/app-check/dist/esm/index.esm.js` |
| `@firebase/ai` | 2.5.0 | `node_modules/@firebase/ai/dist/esm/index.esm.js` |
| `@firebase/component` | 0.7.0 | `node_modules/@firebase/component/dist/esm/index.esm.js` |
| `@firebase/logger` | 0.5.0 | `node_modules/@firebase/logger/dist/esm/index.esm.js` |
| `@firebase/util` | 1.13.0 | `node_modules/@firebase/util/dist/index.esm.js` (+ `dist/postinstall.mjs`, imported by `index.esm.js` line 1) |
| `idb` | 7.1.1 | `node_modules/idb/build/index.js` + `build/wrap-idb-value.js` |

Version check vs the `firebase@12.5.0` bundle: `firebase/package.json`
pins `@firebase/ai 2.5.0`, `@firebase/app 0.14.5`, `@firebase/app-check
0.11.0`, `@firebase/util 1.13.0` — all match exactly. `@firebase/component
0.7.0`, `@firebase/logger 0.5.0` and `idb 7.1.1` match `@firebase/app`'s
own declared dependencies. **No version mismatch.**

## What was NOT copied

- The npm root `firebase-*.js` files — thin shims that import FROM gstatic.
- `.map` files, `.d.ts` files, tests, CJS builds.
- `@firebase/installations` — nothing in the vendored closure imports it
  (verified by grep: only `@firebase/app`, `@firebase/component`,
  `@firebase/logger`, `@firebase/util`, `idb`, and relative
  `./wrap-idb-value.js` / `./postinstall.mjs` appear as import specifiers).
- `@firebase/app-types` — type-only, no runtime import.

## Self-containment

No vendored file imports from `gstatic` or any `http(s)://` URL (verified
by grep — zero matches in import statements, zero `gstatic` occurrences
at all). The only `https://` strings left are runtime API endpoint
constants and comments/doc links inside the SDK code (e.g. the AppCheck
`content-firebaseappcheck.googleapis.com` endpoint, reCAPTCHA URLs, Apache
licence headers) — those are the Google APIs the SDK talks to at runtime,
not module loads. Bare specifiers are resolved by the import map in
`index.html`: `@firebase/app`, `@firebase/app-check`, `@firebase/ai`,
`@firebase/component`, `@firebase/logger`, `@firebase/util`, `idb`.
