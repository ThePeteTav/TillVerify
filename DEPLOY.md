# Deploying TillVerify

The app is a single Node.js process (Express) that serves the API and the
built React app, backed by standard Postgres. It runs on any host that can do
that. [render.yaml](render.yaml) sets up the web service and database on Render
in one step.

## Deploy on Render

1. Create a Render account at render.com and connect your GitHub account.
2. **New +** → **Blueprint** → pick the `ThePeteTav/TillVerify` repo. Render reads `render.yaml`.
3. Fill in the prompted values:
   - `ADMIN_NAME` - your name (first admin login)
   - `ADMIN_PIN` - a 4-5 digit PIN for that login
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL` / `GOOGLE_PRIVATE_KEY` - optional, see below (leave blank to skip)
4. Review the monthly price shown on the Blueprint screen, then **Apply**.
5. When the deploy finishes, open the service URL, tap **Employee Login** (this is the owner sign-in), and enter Employee ID `1` (or `ADMIN_LOGIN_ID` if you set it) and your PIN.
6. Once you're in, you can delete `ADMIN_NAME` / `ADMIN_PIN` from the service's Environment tab. They only matter on a brand-new empty database.

## How companies, stores and logins fit together

- **You (platform owner)** sign in on the main page. You see a list of companies; pick one to manage its Employees, Stores, Reports and Company (logo, color, login link) tabs. Only you can add or delete stores, since stores are what a company pays for.
- **Each company has its own login page** at `https://<your-service>/c/<link-name>` (shown on the company's **Company** tab). Employees bookmark it. It shows the company's logo and colors, and only that company's Employee IDs work on it, so two companies can both use ID `100`.
- **Roles**: *Employee* (counts the till at their assigned stores, one or more), *Manager* (also verifies deposits and manages employees at their stores), *Company Admin* (all stores in the company, can edit store settings, logo and color, but cannot add stores).
- **PIN or password**: everyone uses a 4-5 digit PIN, but the platform owner and Company Admins may use a password of 12-72 characters instead (much harder to guess). Use the **PIN / Password** button in the header to change your own. Changing it signs out your other devices. After 5 wrong tries on an ID, that ID is locked for 15 minutes.
- **One admin for several companies**: the platform owner can open a Company Admin's record (Employees tab → edit) and tick **Also works in these companies**. That person signs in with the same ID and PIN/password on any of those companies' login pages, and a company picker appears in the header so they can switch. They only ever see the companies you ticked, and removing one takes effect immediately. Their Employee ID must not already be used by anyone in those companies. Company Admins themselves can't assign this, only you.
- **Notifications (Teams and Slack)**: Company Admins (and the owner) add destinations on the company's **Notifications** tab by pasting a webhook link: in Teams, a *Workflows* webhook for a chat or channel; in Slack, an *Incoming Webhook*. Each destination picks its events (deposit ready to verify, count off at close, morning deposit off, vendor check), stores, and whether to show detail or only "has a close that needs review". Links are stored encrypted with `SESSION_SECRET`. Only use places employees can't see. The "Verify this deposit" link uses `PUBLIC_URL`, or Render's own `RENDER_EXTERNAL_URL` if unset, so **set `PUBLIC_URL` if you add a custom domain**. Email is not built yet.
- **Two-step login (free)**: the platform owner and Company Admins can turn on two-step login under **Security** in the header. It uses any authenticator app (Google/Microsoft Authenticator, Authy, 1Password...). After the PIN/password they enter a 6-digit code. Setup also gives 10 one-time recovery codes; save them somewhere safe. The secret is stored encrypted with `SESSION_SECRET`, so **don't change `SESSION_SECRET`** (if you do, two-step logins stop working and need resetting).
- **Lost phone?** Use a recovery code at the code prompt. A Company Admin who is locked out can be reset by the platform owner (edit the employee → *Reset two-step login*). If the *owner* loses both phone and recovery codes: in Render → the service → Environment, add `RESET_OWNER_2FA` = `true`, let it redeploy, sign in with your PIN/password, set two-step login up again, then **delete `RESET_OWNER_2FA`** (while it's set, two-step login is switched off for the owner on every restart).
- **Employees are never told** whether their count is off compared to the POS. It is flagged privately for the manager, who counts the deposit bag the next morning in **Morning Review** (a blind count: a wrong count asks for a recount before anything is revealed).

Every push to `main` redeploys automatically. Database tables are created or
updated on each deploy by `npm run db:migrate`.

## Backups (important)

The reconciliation history lives in the database. Use a database plan that
includes automatic backups, and periodically export a copy somewhere you
control:

```bash
pg_dump "<external database URL from Render>" > tillverify-backup.sql
```

## Moving to another host later (Azure, etc.)

Nothing here is Render-specific. On a new host: point it at this repo, set
`DATABASE_URL`, `SESSION_SECRET` (and `PGSSL=false` only if the database is on
a private network), run `npm run db:migrate`, then restore a `pg_dump` backup.
Azure steps if you ever need them: App Service (Node 20, Linux, startup
command `node dist/index.js`) plus Azure Database for PostgreSQL Flexible
Server (Burstable B1ms, high availability off).

## Google Sheets submission (optional)

1. In Google Cloud Console, create a service account, enable the **Google Sheets API**, and generate a JSON key.
2. Share your target Google Sheet with the service account's email as an Editor.
3. Put the key's `client_email` and `private_key` into `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `GOOGLE_PRIVATE_KEY`.
4. In the app: open the company → **Stores** → edit the store → paste the Sheet ID (the part of its URL between `/d/` and `/edit`).
