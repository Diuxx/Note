# Architecture Summary

Note is an Eleventy static PWA with native JavaScript modules, optional Nicolabz
Identity/Drive synchronization, and IndexedDB local persistence.

```text
src/index.njk + Nicolabz Design System -> Eleventy -> dist/web -> Nginx
ui/app.js -> core/store.js -> core/storage.js -> IndexedDB
          -> services/sync.js -> services/identity.js -> Identity -> Google Drive
          -> resources/js/ai-correction.js -> user-selected AI provider
```

- `resources/js/notes.js`, `highlight.js`, and `ai-correction.js` are shared
  validated legacy modules. The original Neutralino UI stays in `resources/`.
- `src/core/notebook.js` migrates JSON v1/v2, validates v3 sync records, partitions
  by UTC creation month, and merges using acknowledged content, not timestamps.
- `src/core/storage.js` stores account-partitioned notebooks and original imports
  atomically. `store.js` rejects stale editor writes. Deletions are tombstones.
- `src/services/` uses Identity cookies and version-checked monthly JSON writes.
  Concurrent variants receive stable recovery IDs; repeated imports preserve edits.
  Failed uploads remain local. Expected-account enforcement still needs Identity support.
  IndexedDB serializes tab writes; Web Locks serialize sync and logout where available.
  Edit-triggered sync reads only dirty months; full refresh discovers remote changes.
  Per-file failures remain pending without blocking unrelated months.
- `src/ui/` renders text safely, uses the shared escaped code highlighter, and
  handles drafts, controls, and optional AI requests. Account selection and sync
  scheduling are separate modules. Session and notebook selection are independent.
- `src/sw.js` caches an explicit build-generated same-origin static list.
  Updates wait for a user action; authenticated API responses are never cached.
- Design System dependency is pinned by Git commit. New UI classes use `nz-`.
  API keys remain in memory; no AI preferences or keys enter Drive documents.
- `npm test` uses Node tests and fake-indexeddb. `npm run build` outputs
  `dist/web`; `npm run dev` serves port 8082. Legacy `npm start`, `setup`, and
  `build:desktop` remain available during migration.

`docs/PROJECT.md` is the protected pre-migration reference and has deliberately
not been rewritten. The user explicitly requested the Eleventy architecture.
See USAGE for deployment requirements and outstanding real-device validation.
