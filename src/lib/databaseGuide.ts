/**
 * ============================================================================
 * ATLAS TRAILS — LIVE DATABASE INTEGRATION GUIDE (FIREBASE / SUPABASE)
 * ============================================================================
 *
 * Out of the box, Atlas Trails persists all account holder profiles, scrypt
 * PIN hashes, receivables/payables ledger transactions, opening company cash balance, and
 * locked salary/revision records on the Express backend (`data/atlas_store.json`)
 * alongside a client-side `localStorage` backup cache (auth tokens are always
 * kept strictly in React memory).
 *
 * To connect a live multi-user cloud database, swap `readStore()` / `writeStore()`
 * in `server.ts` using either option below:
 *
 * ----------------------------------------------------------------------------
 * OPTION A: SUPABASE (PostgreSQL)
 * ----------------------------------------------------------------------------
 * 1. `npm install @supabase/supabase-js`
 * 2. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in server environment
 *    secrets (never expose service_role in VITE_* client env vars).
 * 3. Create tables:
 *    - `account_holders (id, name, username, email, role, designation, pin_salt, pin_hash)`
 *    - `ledger_transactions (id, date, type, account_id, account_name, category, payee, description, amount, payment_mode, is_adjustment, created_at, created_by)`
 *    - `salary_records (id, employee_name, role_title, linked_account_id, initial_salary, current_salary, is_locked, created_at)`
 *    - `salary_revisions (id, salary_id, direction, delta_amount, previous_salary, new_salary, effective_date, reason, created_at, created_by)`
 *
 * ----------------------------------------------------------------------------
 * OPTION B: FIREBASE FIRESTORE (Admin SDK on Express Server)
 * ----------------------------------------------------------------------------
 * 1. `npm install firebase-admin` and configure service account credentials on server.
 * 2. Map collections: `accounts/{id}`, `transactions/{id}`, `salaries/{id}`, `settings/company`.
 * ============================================================================
 */

export const DATABASE_INTEGRATION_GUIDE_VERSION = '2.0.0';
