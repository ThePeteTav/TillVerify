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
- **Roles**: *Employee* (counts the till at their assigned stores, one or more), *Manager* (also verifies deposits and manages employees at their stores), *Company Admin* (all stores in the company; store settings, logo and color; manages managers and employees), *Owner* (one per company, and one person can own several with one login; set by the platform owner: everything a Company Admin can, plus adding and removing Company Admins, the company's name and link, the message connection and the bookkeeper; needs a password and two-step login). Only the platform owner adds or removes stores.
- **PIN or password**: everyone uses a 4-5 digit PIN, but the platform owner and Company Admins may use a password of 12-72 characters instead (much harder to guess). Use the **PIN / Password** button in the header to change your own. Changing it signs out your other devices. After 5 wrong tries on an ID, that ID is locked for 15 minutes.
- **One admin for several companies**: the platform owner can open a Company Admin's record (Employees tab → edit) and tick **Also works in these companies**. That person signs in with the same ID and PIN/password on any of those companies' login pages, and a company picker appears in the header so they can switch. They only ever see the companies you ticked, and removing one takes effect immediately. Their Employee ID must not already be used by anyone in those companies. Company Admins themselves can't assign this, only you.
- **Notifications (Teams and Slack)**: Company Admins (and the owner) set these up on the company's **Notifications** tab. *Direct messages* need one setup per company: a Teams Workflows flow (the steps are on the screen) or a Slack app's bot token with `chat:write`, `users:read` and `users:read.email`. Store managers are messaged automatically once their **work email** is on their employee record; a bookkeeper or anyone else is added as a *person*, and Teams or Slack channels by webhook link. Tick who gets each message in the grid and edit its wording. Follow-ups: a reminder on the store's next open day, a not-verified notice at end of day, and a missing-close alert. Times and time zone are on the same tab, open days on the Stores tab. Holidays aren't skipped. Webhook links and tokens are secrets and are stored encrypted.
- **Two-step login (free)**: the platform owner and Company Admins can turn on two-step login under **Security** in the header. It uses any authenticator app (Google/Microsoft Authenticator, Authy, 1Password...). After the PIN/password they enter a 6-digit code. Setup also gives 10 one-time recovery codes; save them somewhere safe. The secret is stored encrypted with `SESSION_SECRET`, so **don't change `SESSION_SECRET`** (if you do, two-step logins stop working and need resetting).
- **Passkeys (Face ID, Touch ID, Windows Hello)**: with two-step login on, add one under **Security** and it can be used instead of the 6-digit code. The code still works. One made on tillverify.com also works on company addresses (not on the onrender.com address). Turning off or resetting two-step login removes them.
- **Holidays**: add them under Notifications > Closed days (per company). No reminders or alerts are sent on those dates, and anything due waits for the next open day.
- **Lost phone?** Use a recovery code at the code prompt. A Company Admin who is locked out can be reset by the platform owner (edit the employee → *Reset two-step login*). If the *owner* loses both phone and recovery codes: in Render → the service → Environment, add `RESET_OWNER_2FA` = `true`, let it redeploy, sign in with your PIN/password, set two-step login up again, then **delete `RESET_OWNER_2FA`** (while it's set, two-step login is switched off for the owner on every restart).
- **Forgot the owner password?** In Render → the service → Environment, add `RESET_OWNER_PASSWORD` with a temporary password of 12 or more characters and save so it redeploys. Sign in on the main page with it (plus your authenticator code), choose your own, then **delete `RESET_OWNER_PASSWORD`**. Each temporary value works once. The service's Logs show which Employee ID it was set for.
- **Managers can't peek before counting**: until a manager has counted a deposit bag, its amounts and report are locked for managers (screen, PDF and Excel). Company Admins and the owner always see them.
- **Approving an off deposit**: if the bag or the count doesn't match, the manager sees the figures, can fix mistyped amounts, and approves it with a reason. After that only a Company Admin or the owner can correct it. Old values are kept. Vendor check messages go out on approval (at close for stores that don't require a manager's count).
- **Voiding**: nothing is deleted. A manager or Company Admin asks, and a different Company Admin or the Owner approves; the Owner and platform owner can void in one step. Voided closes leave reports, Excel and follow-ups unless *Show voided* is ticked, and keep who, when and why. The Owner and the bookkeeper are always sent a fixed message.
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
