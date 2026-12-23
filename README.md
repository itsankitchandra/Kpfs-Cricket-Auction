# KPFS Premiere League 2027 — Live Cricket Player Auction

Modern, high-energy IPL-style Live Cricket Player Auction web application built with **React, TypeScript, Tailwind CSS, Lucide Icons, Framer Motion, canvas-confetti, PapaParse, SheetJS (`xlsx`), and Supabase**.

## Architecture Highlights
- **Dual-Engine Real-Time Backend:**
  - **Supabase Live Mode:** Uses Supabase Auth, Postgres, Row Level Security (RLS), atomic `FOR UPDATE` Postgres RPCs (`place_bid`, `finalize_expired_round`, `admin_undo_last_bid`), and Realtime subscriptions (`auction_public_state` vs `auction_state`).
  - **Instant Multi-Tab Demo Sandbox Mode:** Works out of the box with zero environment setup using `BroadcastChannel` + `localStorage` so you can test **Admin** in Tab 1 and **multiple anonymous User/Bidders** in Tab 2/3 with synchronized `round_ends_at` countdowns.
- **Strict Bidder Anonymity:**
  - Regular `user` accounts subscribe to `auction_public_state` (which strips `highest_bidder_id`) and query `get_my_bid_status()` for `"You are the highest bidder"` / `"Outbid"` / `"SOLD TO YOU!"`. Other bidders' names, team identities, and bid histories are never exposed to `user` queries or network payloads.

---

## Supabase Setup Guide
1. **Create a Supabase Project** at [supabase.com](https://supabase.com).
2. **Run the SQL Schema:**
   - Open the **SQL Editor** in your Supabase dashboard.
   - Paste the entire contents of [`supabase/schema.sql`](supabase/schema.sql) and run it.
3. **Configure Environment Variables:**
   - Copy `.env.example` to `.env`:
     ```bash
     cp .env.example .env
     ```
   - Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. **Create / Promote an Admin Account:**
   - Sign up via the app (or Supabase Auth) and set `role = 'admin'` in the `profiles` table for your auctioneer account:
     ```sql
     update public.profiles set role = 'admin' where email = 'admin@kpfs.co.in';
     ```
5. **Run Locally:**
   ```bash
   npm install
   npm run dev
   ```
