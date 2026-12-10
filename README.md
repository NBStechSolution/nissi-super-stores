# Nissi Super Stores

Nissi Super Stores – Grocery Store Management, Customer Ordering & Doorstep Delivery Platform.

## Features

- **Interactive Storefront**: Bilingual English / Telugu catalog, voice search, favorites filter, pack-size variants, morning 6:30 AM essentials pass, and utility bill/recharge desk requests.
- **Cart & Checkout**: Coupon validation (`FIRST50`, `NISSI10`, `UGADI20`), ₹199 free-delivery threshold, saved address selection, and Normal vs 15-Minute Emergency delivery options.
- **Order Tracking**: Token-scoped customer order tracking, safe cancellation with automatic stock restoration, re-order flow, doorstep UPI QR preview, and printable receipts.
- **Admin & Delivery Rider Portals**: Role-isolated Supabase Auth portals (`admin`/`manager`/`management` and `staff`/`rider`) with product + variant CRUD, live inventory stock adjustments, real CSV export, live order analytics, rider assignment, store operating status/holiday overrides, and synced announcement banners.

## Setup & Running Locally

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure environment variables (optional — runs in local demo/offline mode without `.env`):
   ```bash
   cp .env.example .env
   ```
   Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

3. Apply Supabase migrations & seed data:
   - `supabase/migrations/20261003120000_production_schema_baseline.sql`
   - `supabase/migrations/20261210120000_complete_production_alignment.sql`
   - `supabase/seed.sql`
   - Deploy Edge Function: `supabase/functions/rider-management/index.ts`

4. Start the development server:
   ```bash
   npm run dev
   ```

5. Run checks & production build:
   ```bash
   npm test
   npm run lint
   npm run build
   ```
