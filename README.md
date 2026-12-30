# Skyla Partnership Intelligence Hub

## 1. Project Overview
An internal partnership enquiry intelligence platform for Skyla Hospitality. It reads partnership enquiries that are collected in a Google Sheet and presents them as a read-only management dashboard: KPIs, searchable enquiry records, and geographic and property analytics.

The application is a small Node.js server with a vanilla JavaScript frontend. It has no database and no npm dependencies, and it never writes to the Sheet.

## 2. Business Objective
Give management one clear view of inbound partnership enquiries: how many arrive, where they come from, what kind of property is offered, and who is making the offer (owner, developer, agent). This replaces manual scanning of the spreadsheet with consistent, reconciled numbers.

## 3. Key Features
- Executive KPIs: total, new, today, this week, this month.
- Enquiry table with search, date, city, property type, size and affiliation filters, sorting and pagination.
- Detail panel for each enquiry, with the original email.
- CSV and XLSX export of the filtered view.
- Duplicate protection: rows are de-duplicated by Gmail Message ID so nothing is counted twice.
- Header-based column mapping, so reordering columns in the Sheet does not break the app. Phone numbers are kept as text and dates are read in Asia/Kolkata.
- Caching with automatic and manual refresh. If a refresh fails, the last good data stays on screen, marked as stale.
- Light and dark themes; responsive layout for desktop, laptop and tablet.

## 4. Technology Stack
- Node.js 18 or newer (built-in `http`, `fetch` and `node:test` only)
- Vanilla JavaScript, HTML and CSS (inline SVG charts)
- Google Sheets, read through its CSV export
- No database, framework or third-party packages

## 5. System Architecture
```
Google Sheet (Enquiry_Data tab, Sync_Logs tab)
        | CSV export over HTTPS, read-only
        v
server/data/sheetsSource.js  ->  server/transform.js (header mapping, validation, de-duplication)
        v
server/data/repository.js (cache, stale-on-failure)  ->  server/analytics.js
        v
server/index.js (JSON API, localhost only)  ->  public/ (dashboard)
```
```
server/index.js        API and static files
server/data/           repository, Sheets source, sample-data source
server/transform.js    header mapping, validation, de-duplication
server/analytics.js    filters and metrics
server/dates.js        date parsing (Asia/Kolkata)
server/export.js       CSV and XLSX writers
public/                frontend
scripts/               connection check, tab listing, sample-data generator
tests/                 automated tests
```

## 6. Dashboard Modules
| Module | Purpose |
|---|---|
| Executive Overview | KPI cards, monthly trend, property type, size and affiliation mix, city ranking |
| Enquiries | Searchable, filterable, sortable table with detail panel and export |
| Geographic Intelligence | City distribution, top locations, property type and size by location |
| Property Intelligence | Type, size and affiliation distributions, cross-analysis, insights computed from the data |

## 7. Google Sheets Integration
The server downloads each tab as CSV (`/export?format=csv&gid=...`). No Google Cloud project, key or sign-in is used.

- `Enquiry_Data` is required. `Sync_Logs` is optional: if it is missing or misconfigured, the dashboard still loads the enquiry data. The `/api/sync` endpoint reports the problem.
- The Sheet must be shared as "Anyone with the link" with Viewer access. Anyone holding the link can then read it, so do not share or publish the link or the spreadsheet ID.
- Run `npm run tabs` to list tab names and their `gid` values.
- `npm run check` reconciles row counts, duplicates and date range against the raw cells and prints no personal details.

Metric definitions: *New* is received within the last `NEW_WINDOW_DAYS` days (default 7, today included). *This week* runs Monday to today. New, today, week and month ignore the From/To filter. Slash dates are read as dd/mm/yyyy. City spellings are merged for charts only.

## 8. Local Installation
Requires Node.js 18 or newer.
```powershell
git clone https://github.com/NandiniDA/skyla-partnership-intelligence-hub.git
cd skyla-partnership-intelligence-hub
copy .env.example .env
```
There is nothing to install: the project has no dependencies.

## 9. Environment Configuration
Edit `.env` (never commit it):

| Variable | Meaning |
|---|---|
| `DATA_SOURCE` | `sheets` for the live Sheet, or `mock` for fictional sample data (development only) |
| `SPREADSHEET_ID` | The part of the Sheet URL between `/d/` and `/edit` |
| `ENQUIRY_GID` | Number after `gid=` when the Enquiry_Data tab is open |
| `LOG_GID` | Number after `gid=` when the Sync_Logs tab is open (optional) |
| `PORT` | Local port, default 3000 |
| `CACHE_TTL_SECONDS` | Cache lifetime, default 60 |
| `AUTO_REFRESH_SECONDS` | Browser auto-refresh interval, default 300 |
| `NEW_WINDOW_DAYS` | Window for "New enquiries", default 7 |

## 10. Running the Application
```powershell
npm run check   # verify the Sheet connection and reconcile counts
npm test        # automated tests (use stubbed or sample data)
npm run dev     # http://localhost:3000
```
The sample data in `server/data/mock` is entirely fictional and is used only by the tests or when `DATA_SOURCE=mock`. The app never substitutes sample data for a failed live connection; it shows the error instead.

## Deploying to Vercel
The backend runs on Vercel as a serverless function (`api/[...slug].js`, configured in `vercel.json`); `public/` is served as static files. Nothing else needs to change.

1. Push to GitHub; Vercel redeploys automatically.
2. In Vercel: Project > Settings > Environment Variables, add for Production: `DATA_SOURCE=sheets`, `SPREADSHEET_ID`, `ENQUIRY_GID`, `LOG_GID` and `DASHBOARD_PASSWORD` (a long, unique password). Then redeploy.
3. Open the site and sign in with the password.

Without `DASHBOARD_PASSWORD` the deployed API returns 503 and no data. Never put these values in the repository.

## 11. Security Considerations
- `.env`, key files and credentials are git-ignored; `.env.example` holds placeholders only.
- No secrets or configuration values are sent to the browser.
- Locally the server listens on `127.0.0.1` only and rejects other Host headers; it always sends CSP and other security headers.
- The Sheet is accessed read-only; the application never writes to it.
- Application logs contain error messages only, never enquiry details.
- All values rendered in the browser are HTML-escaped; CSV export neutralises spreadsheet formulas.
- Locally there is no login and the server listens on `127.0.0.1` only. A deployed copy is protected by a shared password (`DASHBOARD_PASSWORD`, HttpOnly session cookie) and refuses to serve data if no password is set. Use a strong password and consider Vercel Deployment Protection as well.
