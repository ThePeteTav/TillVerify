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
5. When the deploy finishes, open the service URL, tap **Employee Login**, and enter Employee ID `1` (or `ADMIN_LOGIN_ID` if you set it) and your PIN.
6. Once you're in, you can delete `ADMIN_NAME` / `ADMIN_PIN` from the service's Environment tab. They only matter on a brand-new empty database.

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
4. In the app: Admin → Drawer Settings → paste the Sheet ID (the part of its URL between `/d/` and `/edit`).
