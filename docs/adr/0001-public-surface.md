# ADR 0001 — Public surface is server-rendered HTML

Date: 2026-12-03. Status: accepted.

Next.js, React, and Tailwind were considered and not adopted. The public application is HTML rendered by `src/public-server.ts` with a small stylesheet in `src/render.ts`. Pages work without a client bundle. The browser campaign exercised the workspaces from that HTML.

A later component system would be a new decision. It is not required for the checks this repository records.
