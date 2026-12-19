# Deployment and private submission

This project is a React/Vite frontend, a Node.js/Express API and a
MongoDB database. The server enforces permissions and computes every
festival outcome; the browser only presents server state.

## Services

| Piece | Host | Source in this repository |
| --- | --- | --- |
| Frontend (HTTPS site) | Vercel | `Frontend/` |
| API | Render | `Backend/` |
| Database | MongoDB Atlas (replica set, required for transactions) | — |

Current public addresses recorded in the code/config:

- Site: `https://websitesecond.vercel.app`
- API base: `https://react-express-website2.onrender.com/api`
- Health check: `GET https://react-express-website2.onrender.com/api/health`

The health response reports status, database connection state and the
deployed commit id when the platform exposes it. It never reports
environment values.

## Backend (Render)

- Root directory: `Backend`
- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/api/health`

Environment variables (names only — set real values in Render, never
in Git):

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set to `production`. |
| `PORT` | Provided by Render; the app also defaults to 3000 locally. |
| `MONGODB_URI` | Atlas connection string for a replica set. |
| `JWT_SECRET` | Long random secret, 32+ characters. The server refuses to start if it is missing, a placeholder, or under 16 characters. |
| `JWT_EXPIRES_IN` | Token lifetime, for example `1d`. |
| `CORS_ORIGINS` | Optional extra comma-separated frontend origins. The deployed Vercel origin and local Vite origins are allowed by default. |
| `TRUST_PROXY` | Set to `true` on Render so rate limiting sees the client IP through the proxy. |

The server validates `MONGODB_URI`, `JWT_SECRET` and `PORT` at startup
and exits with the names of any problems. Values are never logged.

## Frontend (Vercel)

- Root directory: `Frontend`
- Build command: `npm run build`
- Output directory: `dist`
- `Frontend/vercel.json` rewrites SPA routes to the app entry.

Environment variables:

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | API base ending in `/api`. Leave unset to use the deployed Render API fallback in `Frontend/src/Services/apiConfig.js`, or set it explicitly to the same value. |

## Deploying a new commit

1. Push to `main` on GitHub.
2. Confirm Vercel and Render both picked up the same commit. If either
   service has auto-deploy disabled, trigger **Deploy latest commit**
   (Vercel) / **Manual Deploy → Deploy latest commit** (Render) from
   the dashboard. Dashboard access is required; it cannot be done from
   this repository alone.
3. Check `GET /api/health`: `status` is `ok`, `database` is
   `connected`, and `commit` matches the pushed commit when the
   platform exposes it.
4. Open the site, browse the public programme and results, and sign in
   once per role to confirm independent sessions agree after refresh.

Rollback: redeploy the previous commit from the Vercel/Render
dashboard, or revert the commit on `main` and let auto-deploy run.
Database changes in this project are additive fields/indexes, so the
previous code can run against the newer database shape.

## Dedicated assessment accounts

Assessment accounts are created with the seed script, using values
supplied privately at runtime. Nothing is committed and passwords are
never printed.

```bash
cd Backend
MONGODB_URI='<production Atlas URI>' \
ASSESSMENT_ADMIN_EMAIL='<private>' \
ASSESSMENT_ADMIN_PASSWORD='<private, 12+ characters>' \
ASSESSMENT_ORGANIZER_EMAIL='<private>' \
ASSESSMENT_ORGANIZER_PASSWORD='<private, 12+ characters>' \
ASSESSMENT_PARTICIPANT_EMAIL='<private>' \
ASSESSMENT_PARTICIPANT_PASSWORD='<private, 12+ characters>' \
ASSESSMENT_PARTICIPANT_UNIVERSITY='<university>' \
ASSESSMENT_PARTICIPANT_DIVISION=B \
ASSESSMENT_JUDGE1_EMAIL='<private>' \
ASSESSMENT_JUDGE1_PASSWORD='<private, 12+ characters>' \
ASSESSMENT_JUDGE2_EMAIL='<private>' \
ASSESSMENT_JUDGE2_PASSWORD='<private, 12+ characters>' \
ASSESSMENT_JUDGE3_EMAIL='<private>' \
ASSESSMENT_JUDGE3_PASSWORD='<private, 12+ characters>' \
npm run seed:assessment
```

The script refuses missing, invalid, duplicate or weak values before
connecting. It creates or updates exactly six marked accounts
(`isAssessmentAccount: true`): Admin, Organizer, Participant and
Judges 1–3. Re-running with new passwords rotates them. Assign the
three assessment judges to a scheduled competition through the normal
organizer scheduling flow before assessment.

## Private submission checklist

Submit these through the private assessment channel only — never in
GitHub, the README, issues or pull requests:

- [ ] HTTPS site URL
- [ ] API base URL
- [ ] GitHub repository URL
- [ ] Final commit ID (full SHA from `main`)
- [ ] Assessment Admin email + password
- [ ] Assessment Organizer email + password
- [ ] Assessment Participant email + password
- [ ] Assessment Judge 1 email + password
- [ ] Assessment Judge 2 email + password
- [ ] Assessment Judge 3 email + password
- [ ] Confirmation that `/api/health` reports the final commit and a
      connected database
- [ ] Confirmation that no credentials remain anywhere in the
      repository or its history (rotate any that were ever committed)

## Security notes and known limitations

- Passwords are bcrypt-hashed; JWTs are verified against the
  server-side user record on every request, so role changes take
  effect immediately.
- The browser stores the JWT in `localStorage` (existing behaviour).
  That means any future XSS flaw could expose a token; the API sends
  restrictive security headers and the frontend must keep treating all
  rendered user content as untrusted. Moving to httpOnly cookies is a
  future change that needs coordinated frontend/backend work.
- Rate limiting for auth, payment submission and appeal submission is
  in-memory and therefore per-instance. It is a brake on the current
  single-instance deployment, not a distributed quota.
- Request bodies are capped at 100 KB, unknown routes return JSON
  404s, and error responses never include stack traces.
