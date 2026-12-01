# ITZICECOLD KEY GENERATOR PANEL

A self-hostable web panel for managing licenses for your own app/service.

## Included
- Admin login and dashboard
- Generate 1-day, 7-day, and 30-day keys
- Copy generated keys
- Expiration checks
- Revoke keys
- First-login device binding
- User login with a license key
- SQLite persistence and password hashing

## Run locally
1. Install Node.js 20 or newer.
2. Extract this project.
3. Copy `.env.example` to `.env`.
4. Change `ADMIN_PASSWORD` and `SESSION_SECRET` in `.env`.
5. In this folder, run:

   ```bash
   npm install
   npm start
   ```

6. Open `http://localhost:3000`.

## Initial admin login
Use the values configured in `.env`:
- Username: value of `ADMIN_USERNAME` (default `admin`)
- Password: value of `ADMIN_PASSWORD`

The example password in `.env.example` is only a placeholder. Set your own strong password before starting the server. If the database already exists, changing `ADMIN_PASSWORD` will not overwrite the existing password; use the dashboard's Change Admin Password form.

## Deploy to a public web link
This ZIP is the complete application, but it is not hosted yet. To get a public HTTPS link:
1. Create a Node.js web service on a hosting provider that supports persistent disk storage.
2. Upload this project or connect its Git repository.
3. Set environment variables: `NODE_ENV=production`, `PORT` (provider usually sets this), `SESSION_SECRET` (random 32+ character value), `ADMIN_USERNAME`, and `ADMIN_PASSWORD`.
4. Attach persistent storage for the `data/` directory. SQLite data must persist across restarts/deploys.
5. Enable HTTPS. The app sets secure session cookies in production.

Do not deploy with the example password or development session secret. Keep `.env` private and never upload it to a public repository.

## Important notes
- Device binding uses a browser-generated device token stored in localStorage. It is a practical basic binding mechanism, not hardware-level identity; clearing browser data or changing browsers can change the token.
- This project is for licensing software/services you own or are authorized to manage. It does not bypass another app's authentication, anti-cheat, or access controls.
- For production use, add backups, monitoring, CSRF protection, and an admin password reset procedure.
