# PO Division Portal

One app that works in the **web browser** and as an **Android APK**.
The APK opens the live website, so **every update you deploy to Vercel shows up in the APK automatically** — nobody has to reinstall.

## How it works

| Who | How they use it |
|---|---|
| **Superadmin** (mobile `9626262427`) | Logs in, creates divisions, creates one admin per division, sees every division's dashboard. |
| **Division admin** | Logs in with their mobile + password. Uploads/edits the office list, runs the Aadhaar dashboard and the **Stock Branch** for **their division only**, shares the division link. |
| **Module user** | Logs in with mobile + password. Gets **View**, **Edit** or **Admin** on single modules (Aadhaar, Stock Branch, System Admin) of one division. A module **Admin** can add users and give them View / Edit on that module. Set up from **Users & Access**. |
| **Office staff** | **No login.** Open the division link (e.g. `https://your-app.vercel.app/d/namakkal`), filter by Sub Division, search their office, see the Station ID, and enter today's **New / MBU / Other** counts. The phone remembers their office for next time. |

### Modules
- **Aadhaar** (ready): daily New / MBU / Other per office.
  - Dashboard: total offices, **Updated**, **Not updated** (tap to see the list), totals, sub-division progress, copy/WhatsApp the not-updated list as a reminder, admin can enter or correct any office's figures.
  - Report: any date range, office-wise totals, days missed, CSV export (summary and day-wise).
  - Office staff can enter today or up to 7 days back; correcting an existing entry overwrites it.
  - Optional **PIN** per division so only staff who know it can submit.
- **Stock Branch** (ready), for the division admin:
  - *Purchase*: Vendor, Item Details (with the instruction lines printed on invoices), Stock Purchase (auto total = qty × rate, financial-year filter), Account Code Details.
  - *Sales*: Sale Indent — one office with many items, or one item to many offices at once; indent numbers are automatic per office per financial year; warns when stock is short. Acknowledgement Status — pending acknowledgements per office/indent, "Mark received" with date.
  - *Inventory*: Main Stock — available = purchased − issued, grouped Available / Not_Available, tap an item for its full in/out history.
  - *Reports*: Sale Invoice Report (Office_Wise / Item_Wise / Both, filter by SO/HO, office, item, dates) with **Print_Invoice** (one A4 page per indent), Purchase Report (by item / vendor / account code).
  - *Import from Excel*: upload the existing stock workbook (Office_Details, Vendor, Item_Details, Account_Code_Details, Stock_Purchase, Stock_Sales sheets) to bring all old records in. Safe to repeat.
- **System Admin**: shown as "Coming soon".

### Missent & Redirection
- **Setup, once:** run `supabase/missent.sql` in the Supabase SQL Editor (after `schema.sql` and `module-access.sql`), then as superadmin open **Admin > Pincode List** and upload the all-India pincode CSV. Only office types **PO** and **HO** are kept; the list is shared by all divisions.
- Office staff open `/missent/<division-link>` (no login, same PIN as the Aadhaar link), pick their HO / SO and the date (today or up to 7 days back), and enter each article with its own pincode, office redirected to and reason (**Add another article** for more). An office with none presses **Mark Nil**, so it does not show as not updated.
- An article number can be typed, scanned with the phone camera (**Scan**; keep scanning for more articles) or read by a handheld barcode scanner: tap in the number box and scan one after another, each gets its own block. Live camera scanning inside the Android app needs the APK built after this change; older APKs can use **Take a photo**.
- Each article can have an optional **photo**, shrunk on the phone and kept in Supabase Storage (private bucket `missent`), not in the database. Division users press **View** in the article list. The superadmin deletes old photos by date under **Clear article photos** on the Missent page; the entries stay. Databases set up before photos were added: run `supabase/missent.sql` again.
- Article numbers are checked (2 letters, 9 digits, 2 letters, and the postal check digit), so typing mistakes are refused.
- **Missent** (menu): articles, office wise consolidation, redirected office wise, updated and not-updated lists for any dates, all in order of office name; WhatsApp reminder and image; Excel export with the sheets Consolidation, Missent, Updated and Not updated. Users with Edit can enter, correct or delete for any past date.

### Users & module access
**Users & Access** (menu) is open to the superadmin, division admins and module admins.
- **View**: can open the module and its reports, but not add, change or delete anything.
- **Edit**: can also add, change and delete records in that module.
- **Admin**: can also create users in the division and give them View / Edit on that module. Only the division admin or superadmin can give Admin.
- Division admins keep full access to every module of their division. The rules are enforced in the database, not just hidden in the screens.
- Existing databases: run `supabase/module-access.sql` once (after `schema.sql` and `it-inventory.sql`).

### Aadhaar Operator ID and Targets
- The daily update form (public link and the admin Enter / Edit box) has an optional **Operator ID**. It shows in the dashboard (single day) and in the CSV exports. The public link remembers the last Operator ID used for each office on that phone.
- Opening the public link always starts on **Find your office**; it no longer jumps into the last office used.
- **Find your office** shows each office's last updated date: green when today's entry is in, red when it is not. Existing databases: run `supabase/aadhar-last-update.sql` once; without it only the last 7 days are checked.
- **Aadhaar Targets** (menu): the division admin, Aadhaar module admins and users with **Edit** on Aadhaar set a target (transactions and/or ₹ amount) for a period, for one office, every office, a sub division or the whole division. Pick a **Target period** to see target vs achieved, balance, achievement %, and status (Achieved / On track / Behind / Not achieved); Export CSV. Users with **View** see the report only.
- Setup: run `supabase/aadhar-targets.sql` once (after `schema.sql` and `module-access.sql`).
- **Aadhaar Daily Upload** (menu): one day's **New**, **MBU** (with + without amount) and **Other** (biometric + demographic) per office, kits of the same office added together, for entering in the other website. **Change order** puts the offices in any order (needs **Edit**). Run `supabase/aadhar-upload-order.sql` once so the order is shared by the whole division; without it the order stays on the device where it was set.
- **Aadhaar UIDAI Check** (menu): upload the **Kit Date-wise Report** (.xlsx) from the UIDAI dashboard and compare its counts with the entries saved by the offices, office wise, date wise and as a list of differences. A file without dates (one total per kit) also works: select the one day it is for. Kits are matched by Station ID. Only dates with UIDAI data are compared; closing dates that are 0 for every kit are not saved, because UIDAI has not published them yet. Uploading the same dates again replaces them. Uploading needs **Edit**. Setup: run `supabase/aadhar-uidai.sql` once (after `schema.sql` and `module-access.sql`).

### Area Directory (Area Data Collection)
One common public link per division, `https://your-app.vercel.app/area/<division-link>`, no login. Staff pick **Sub Division → HO / SO / BO → their office** and add the areas, streets, villages and addressees (firms, schools, banks) it delivers to, with an optional Beat No. Nothing is published until it is approved.
- **Area Directory** (menu, module `area`): *Awaiting* — approve / reject one by one, per office or in bulk; *Directory* — search, edit, delete, add entries directly, Export CSV; *Offices* — offices with no areas / under 5, copy or WhatsApp a reminder; *Link & contact* — share the link, open / close it, and set the **"For any query, contact …"** person shown on the public page.
- **Who approves**: the division admin and users given **Edit** (or **Admin**) on *Area Directory* in **Users & Access**. Contact person and link status: division admin or Area Directory module admin.
- Staff can edit or withdraw what they sent from the same phone while it awaits approval; changes to an approved entry go for approval as a correction.
- Public **PIN Code Directory** search: `/area/<division-link>/directory`.
- Setup: run `supabase/area-directory.sql` once (after `schema.sql` and `module-access.sql`).

### Booking Analysis
Articles booked and revenue from the booking file (CSV / Excel, one row per office and product).
- **Upload data** (needs **Edit**): the file has no date inside, so each file is saved with its **booking date** (one day, or a From / To period such as a month). The date is suggested from the file name and can be changed. The same day can never be counted twice; uploading the same dates again asks before replacing.
- **Overview**, **Products**, **Offices**, **Nil & low booking**: choose a month, dates or the latest day, and a product or product group. Change compares the average per day with the month before, so a part month can be compared with a full month. Days not uploaded are listed on top.
- A period file is one total, so it only counts when the chosen dates include all of it.
- **Digital payments**: choose the date and the Booking Paymentwise Report (CSV / Excel) to compare cash with digital (QR Scan + SBIPOS / SBIEPAY) by division, sub division and office. The file is only read on the screen; nothing is saved in the database.
- Setup: run `supabase/booking-analysis.sql` once (after `schema.sql` and `module-access.sql`).

### POSB
Accounts opened, closed and net addition from the Finacle **Product Wise A/C Report** (one opened file and one closed file, .xlsx / .csv).
- **Upload data** (needs **Edit**): first the **From date** and **To date**, then the opened and closed files. Any dates may be uploaded, also overlapping: the portal adds and subtracts the files (01-04 to 23-12 less 01-04 to 30-11 gives December). The same dates again ask before replacing. The Total line of the file is ignored.
- Offices are recognised by `SOL_ID_BO_Code` in Office Details. New ones are matched by name while uploading, and their code and `Finacle_Office_Name` are saved.
- **Performance**: **From date** and **To date**, then top offices, sub division ranking, scheme wise net addition and a searchable list of every office (growing, losing, opened none); WhatsApp image. Only dates that the uploaded files can give are shown; for other dates the nearest ones are offered.
- **Daily report**: the sheets of the POSB MASTER file (division, each sub division, PPF, SSA, SCSS, B.Os below 10 accounts) as on any date the files reach; Excel and WhatsApp image.
- **Targets**: year target per office, typed, filled for all or uploaded; a blank month target is one twelfth of the year.
- Setup: run `supabase/posb.sql` once (after `schema.sql`, `module-access.sql` and `spm.sql`).

### SPM: Half Margin and Interest Posting

- For sub offices (and head offices with B.Os). In **Users & Access** give **SPM** View / Edit and choose the office: the login opens only that office and its B.Os. Division admins see every office and when its tool last synced.
- **Import files**: Last Balance report (one per scheme), HFTI file and Long Book. Reports come out B.O wise as PDF or Excel. **Enter arrived passbooks** records passbooks received for interest posting, per financial year.
- **Who sees which offices** (Office Details, Map): superadmin every division, division admin and users their own division, an SPM only their own S.O / H.O and its B.Os. `supabase/spm.sql` enforces this in the database too.
- B.Os come from **Office Details** (Sub Office Name). The **Finacle Facility ID** tells which B.O a transaction belongs to; the SPM can fill it under **B.O codes**, where it is suggested from the files.
- **SPM Tool**: a Windows program for the office computer, downloaded from the SPM menu. It works without internet and syncs automatically or with **Sync now**; the last sync date and time is always shown. When the same entry was changed in both places, the later change is kept.
- Setup: run `supabase/spm.sql` once (after `schema.sql` and `module-access.sql`). The tool is built by the **Build SPM Tool** workflow (no variables needed). To build it on a Windows PC instead: `npm run tool:build` (installer in `desktop/dist`).

### WhatsApp images
Reports have a **WhatsApp image** button that draws what is on the screen (same dates, filters and sorting) as a picture. A long list becomes more than one image.
- **Share to WhatsApp** opens the share screen; **Download** saves the PNG; **Copy image** (computer) lets you paste it in WhatsApp Web with Ctrl + V.
- Available in Booking Analysis, Aadhaar (dashboard, report, targets, daily upload, public Status tab), Area Directory offices, Stock (main stock, acknowledgements, purchase and invoice reports), System Admin lists and reports, and the Complaints / RTI monthly report. Phone numbers and names of complainants are left out.
- **In the APK, sharing needs a new APK** (the app now includes the Share and Filesystem plugins): run the **Build Android APK** workflow once and reinstall. Older APKs show the image but cannot send it.

### Map
**Map** (menu and Home tile) shows every office of the division on a map, coloured by type (H.O, S.O, B.O, Sub Division, Division). Made for field visits:
- **Near me** lists the closest offices with distance and follows your position; **Navigate** opens Google Maps turn-by-turn driving to the office.
- Search by office name, ID, pincode or S.O; filter by sub division or office type; Road / Satellite and a **Night** (dark) map.
- **Trip**: add up to 10 offices, order them by shortest hops, and start the whole route in Google Maps.
- Office location comes from the `Latitude` / `Longitude` columns of Office Details. Existing databases: run `supabase/office-location.sql` once.

### Office Details — one common template for all modules
Every module uses the same office list. On **Office Details** each division can **Download template** (Excel) and **Upload Excel / CSV**. Columns (same as the existing Office_Details sheet):
`Office_Apt_ID, Office_Name, Office_Type, Office_Address, Office_Pincode, Sub_Office_Name, Sub_Division_Name, Head_Office_Name, Division_Name, Office_Incharge_Designation, Office_Incharge_Name, Office_Incharge_Mobile, Latitude, Longitude, Aadhaar_Station_ID`.
Only offices with an Aadhaar centre need `Aadhaar_Station_ID` (two stations: `ST001, ST002`). Extra columns in the file are ignored, and re-uploading updates offices by `Office_Apt_ID`.

## Project layout

```
api/admin-users.js       Vercel function: superadmin creates / resets / removes admins
supabase/schema.sql      Database tables, security rules and functions (run once)
src/pages/               Login, Home, Divisions, Offices (common master), AadharDashboard, AadharReport, PublicEntry (/d/:slug)
src/pages/stock/         Stock Branch screens
src/officeTemplate.js    The common office template (columns, parsing, import)
supabase/reset.sql       Only if you ran an older schema.sql: wipes portal tables so the new schema can be applied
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
6. **Project Settings → API Keys**: copy the **Project URL**, the **publishable** key (`sb_publishable_…`) and the **secret** key (`sb_secret_…`, keep it secret).

### 2. Vercel
1. Import the GitHub repo `boltap-tec/postoffice` in Vercel (framework: **Vite**, defaults are fine).
2. **Settings → Environment Variables**:
   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | Project URL |
   | `VITE_SUPABASE_ANON_KEY` | publishable key (`sb_publishable_…`) |
   | `SUPABASE_SERVICE_ROLE_KEY` | secret key (`sb_secret_…`) |
   | `VITE_LOGIN_EMAIL_DOMAIN` | `po.local` |
3. Deploy. Open the site and log in with `9626262427` and the password from step 1.5.

### 3. First use
1. **Divisions & Admins** → add a division (e.g. *Namakkal*, link name `namakkal`).
2. **Manage** → create the division admin (name, mobile, password).
3. **Office Details** → pick the division → **Download template**, fill it (or use your existing Office_Details sheet) → **Upload Excel / CSV**.
4. Share the Aadhaar division link (Copy / WhatsApp buttons on the Home or Divisions page).
5. **Stock Branch → Import from Excel** → upload the existing stock workbook to bring in vendors, items, purchases, indents and acknowledgements.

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
- Every logged-in user can change their own password with the **Password** button in the top bar (the current password is needed). If it is forgotten, an admin resets it from **Users & Access** / **Divisions & Admins**.
- All rules are enforced in the database (Row Level Security): an admin can only read/change their own division; only the superadmin manages divisions and admins.
- The public link can only list offices, submit Aadhaar figures and see updated/not-updated status — it cannot read the numbers or anything else.
- Never put the secret (`sb_secret_…` / service_role) key in a `VITE_` variable, and never commit `.env.local`.
- Printing invoices works from a desktop/laptop browser. Inside the Android APK, open the same page in Chrome to print.
