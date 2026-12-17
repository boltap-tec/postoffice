# PO Division Portal

One app that works in the **web browser** and as an **Android APK**.
The APK opens the live website, so **every update you deploy to Vercel shows up in the APK automatically** — nobody has to reinstall.

## How it works

| Who | How they use it |
|---|---|
| **Superadmin** (mobile `9626262427`) | Logs in, creates divisions, creates one admin per division, sees every division's dashboard. |
| **Division admin** | Logs in with their mobile + password. Uploads/edits the office list, views the dashboard and reports for **their division only**, shares the division link. |
| **Office staff** | **No login.** Open the division link (e.g. `https://your-app.vercel.app/d/namakkal`), filter by Sub Division, search their office, see the Station ID, and enter today's **New / MBU / Other** counts. The phone remembers their office for next time. |

### Modules
- **Aadhaar** (ready): daily New / MBU / Other per office.
  - Dashboard: total offices, **Updated**, **Not updated** (tap to see the list), totals, sub-division progress, copy/WhatsApp the not-updated list as a reminder, admin can enter or correct any office's figures.
  - Report: any date range, office-wise totals, days missed, CSV export (summary and day-wise).
  - Office staff can enter today or up to 7 days back; correcting an existing entry overwrites it.
  - Optional **PIN** per division so only staff who know it can submit.
- **Stock**, **System Admin**: shown as "Coming soon" (the `modules` table makes it easy to add more).

## Project layout

```
api/admin-users.js       Vercel function: superadmin creates / resets / removes admins
supabase/schema.sql      Database tables, security rules and functions (run once)
src/pages/               Login, Home, Divisions, Offices, AadharDashboard, AadharReport, PublicEntry (/d/:slug)
scripts/cap-config.mjs   Writes the Capacitor (APK) config pointing to your live URL
.github/workflows/android.yml   Builds the APK on GitHub
```

---

## Setup (one time)

### 1. Supabase
1. Create a project at supabase.com.
2. **SQL Editor → New query** → paste all of `supabase/schema.sql` → **Run**.
3. **Authentication → Sign In / Providers → Email**: keep Email enabled, turn **OFF "Confirm email"**.
4. **Authentication → Sign In / Providers**: turn **OFF "Allow new users to sign up"** (only the superadmin creates users).
5. **Authentication → Users → Add user → Create new user**:
   - Email: `9626262427@po.local`
   - Password: (choose a strong one)
   - Tick **Auto Confirm User**.
   This account automatically becomes **superadmin**.
6. **Project Settings → API**: copy the **Project URL**, the **anon public** key and the **service_role** key (keep the service_role key secret).

### 2. Vercel
1. Import the GitHub repo `boltap-tec/postoffice` in Vercel (framework: **Vite**, defaults are fine).
2. **Settings → Environment Variables**:
   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | Project URL |
   | `VITE_SUPABASE_ANON_KEY` | anon public key |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role key |
   | `VITE_LOGIN_EMAIL_DOMAIN` | `po.local` |
3. Deploy. Open the site and log in with `9626262427` and the password from step 1.5.

### 3. First use
1. **Divisions & Admins** → add a division (e.g. *Namakkal*, link name `namakkal`).
2. **Manage** → create the division admin (name, mobile, password).
3. **Offices** → pick the division → **Upload CSV** with columns
   `Division, Sub Division, Office_id, office_name, Station_ID`
   (Google Sheets: File → Download → CSV). If an office has two stations, put two rows with different Station_ID.
4. Share the division link (Copy / WhatsApp buttons on the Home or Divisions page).

### 4. Android APK
1. GitHub repo → **Settings → Secrets and variables → Actions → Variables** → **New variable** `APP_URL` = your Vercel URL (e.g. `https://postoffice.vercel.app`).
2. **Actions** tab → **Build Android APK** → **Run workflow**.
3. When it finishes, download from **Releases → latest-apk → PO-Portal.apk** (or the run's artifacts) and install on phones (allow "Install unknown apps").
4. Optional, recommended: from the first run, download the `signing-key` artifact, and save its text as a repo **Secret** named `ANDROID_DEBUG_KEYSTORE`. Future APK builds then install over the old app without uninstalling.

You only rebuild the APK if the website **address**, app name or icon changes. Normal changes: push to GitHub → Vercel deploys → web and APK both show the new version.

---

## Local development

```bash
npm install
cp .env.example .env.local   # fill in your Supabase values
npm run dev                  # http://localhost:5173
```
`/api/admin-users` (creating admins) only runs on Vercel or with `npx vercel dev`.

## Security notes
- All rules are enforced in the database (Row Level Security): an admin can only read/change their own division; only the superadmin manages divisions and admins.
- The public link can only list offices, submit Aadhaar figures and see updated/not-updated status — it cannot read the numbers or anything else.
- Never put the `service_role` key in a `VITE_` variable.
