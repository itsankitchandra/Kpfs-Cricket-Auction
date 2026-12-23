# KPFS Premiere League 2027 — Live Cricket Player Auction

Real-time KPFS Live Cricket Player Auction platform built with **React, TypeScript, Tailwind CSS, Framer Motion, Lucide Icons, canvas-confetti, PapaParse, SheetJS (`xlsx`), and Supabase** — hosted on **Vercel** with automatic **GitHub (`main`) → Vercel CI/CD** deployments.

## Deployment Workflow (GitHub First → Vercel Auto-Deploy)
1. Make & test code changes locally:
   ```bash
   npm test
   npm run build
   ```
2. Commit & push changes to **GitHub** (`https://github.com/itsankitchandra/Kpfs-Cricket-Auction.git`, branch `main`):
   ```bash
   git add -A
   git commit -m "Describe change"
   git push origin main
   ```
3. **Vercel Automatic Build & Production Deploy:**
   - Vercel project `kpfs-premiere-league-2027` is linked to `itsankitchandra/Kpfs-Cricket-Auction` (`productionBranch: main`).
   - Every push to `main` automatically triggers Vercel to run `npm install`, `npm test && npm run build` (`node --test tests/calc.test.ts` + `tsc -b && vite build`), deploy `dist/` + `api/*` serverless functions, and alias `https://kpfs-premiere-league-2027.vercel.app`.
   - Never commit `.env`, `.env.local`, or `.vercel`; configure secrets cleanly in Vercel Project Environment Variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, plus SMTP/Resend keys if email invites are enabled).

---

## Core Architecture
- **Supabase Cloud Realtime + Atomic RPCs:** Postgres RLS policies, `auction_public_state` vs `auction_state` separation, `place_bid` & `admin_place_bid_for_team` atomic locks, and Realtime broadcast channel sync for the Black & Red Casino Roulette Wheel.
- **Category Reserve & Purse Engine ([`src/utils/calc.ts`](src/utils/calc.ts)):** Configurable `teamBudget`, `Boys` & `Girls` slot counts and base prices enforced live in both UI and Postgres (`supabase/category_budget_rules_upgrade.sql`).
- **Role-Separated Portals:**
  - **Admin Host Portal** (`Stage`, `Boards`, `Players`, `Teams`, `Themes`, `Rules` + live Purse Ledger)
  - **Roulette Handler Portal** (Spin & touch/flick control)
  - **Team Captain Portal** (Live bidding with Category Reserve & Max Bid guardrails)
  - **Public Projector** (`/?view=projector`) & **Player Registration** (`/?view=register`)
