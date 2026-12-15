# Student Project Allocator

A no-login student assignment website for pairs. It allocates one unique project from a pool of 55 MongoDB + frontend project ideas and permanently locks the assignment for each pair.

## Stack
- Cloudflare Workers (API + static-site serving)
- Cloudflare D1 (transactional storage and uniqueness)
- Plain HTML/CSS/JavaScript frontend
- Admin spreadsheet-style table with CSV export

D1 is used instead of an actual `.xlsx` file because concurrent submissions and uniqueness constraints need a database. The admin page displays the records in a spreadsheet-like grid and exports Excel-compatible CSV.

## Features
- Student form: class, section, two names, two enrollment numbers.
- Pair identity is based on normalized enrollment numbers + class + section, so the same pair cannot draw again by changing name spelling.
- One project per pair; a pair's first assignment is immutable.
- Unique project allocation across all groups; no project repeats.
- Atomic D1 transaction protects against simultaneous submissions.
- Admin control panel protected by `ADMIN_TOKEN`; students do not need accounts. The panel lists all 55 projects, lets instructors mark unassigned projects unavailable/available, and shows live group/project counts. Assigned projects are locked and cannot be changed.
- CSV export opens in Excel / Google Sheets.
- Admins can delete one group allocation to release its project back to the available pool, or reset all group registrations at once. Both actions require the admin token and an explicit confirmation. Reset preserves projects manually marked unavailable.
- 55 seeded project ideas, each with a MongoDB backend and frontend starting brief. Students define detailed features, scope, user stories, and requirements themselves.

## Deploy to Cloudflare
1. Install Node.js 20+ and Wrangler:
   ```bash
   npm install
   ```
2. Create a D1 database:
   ```bash
   npx wrangler d1 create student-projects
   ```
3. Copy the returned `database_id` into `wrangler.toml`.
4. Initialize schema and seed all 55 ideas:
   ```bash
   npx wrangler d1 execute student-projects --remote --file=./schema.sql
   npx wrangler d1 execute student-projects --remote --file=./seed.sql
   ```
5. Set the admin secret:
   ```bash
   npx wrangler secret put ADMIN_TOKEN
   ```
   Enter a long random secret. Keep it private.
6. Deploy:
   ```bash
   npx wrangler deploy
   ```
7. Open the deployed Worker URL. Students can use the assignment form. For the spreadsheet view, open `/admin` and enter the admin token.

For an existing database, run the one-time availability migration before deploying the updated Worker:
```bash
npx wrangler d1 execute student-projects --remote --file=./migration_availability.sql
```
New databases already get the availability field from `schema.sql`.

For local development:
```bash
npm run dev
```
Create a local D1 database using Wrangler's local D1 workflow and apply `schema.sql` and `seed.sql`.

## Important operational notes
- Do not expose `ADMIN_TOKEN` in frontend code or commit it to source control.
- The admin token is a shared bearer secret. Anyone with it can view/export student records.
- There are exactly 55 projects. Only projects marked available and not yet assigned can be drawn. Once the available pool is exhausted, new pairs receive a “no projects left” message. Projects marked unavailable remain in the pool and can be re-enabled by the instructor until assigned.
- The backend stores enrollment numbers as text to preserve leading zeroes.
- This is designed for class use, not high-security identity verification. Since students do not log in, a pair could submit someone else's enrollment numbers. Verify entries against your official class list if this matters.
- To reset registrations for a new semester, use **Reset all groups** in `/admin`. This deletes all group registrations and releases assigned projects while preserving each project’s availability setting. Export a CSV backup first if you need to retain the old register.
