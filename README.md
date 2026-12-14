# MDF Tracker

Live, read-only MDF material and production tracking for CL Gupta Exports Ltd. The Google Sheet remains the source of truth; records are keyed by their actual sheet row so repeated SKUs are not merged.

## Run locally

```powershell
npm install
npm run dev
```

Open the Vite URL printed in the terminal. The React app fetches `/api/records` from the local Express service, which retrieves and parses the sheet's CSV export. The app synchronizes on load and every 45 seconds; Refresh requests a new export immediately.

For production, build the frontend and run the Express service:

```powershell
npm run build
npm start
```

The server serves the built app and its `/api` endpoints. Configure `PORT`, `GOOGLE_SHEET_ID`, and `GOOGLE_SHEET_GID` as environment variables to use a different sheet or tab. Do not put credentials or access tokens in frontend code.

## Sheet access and write-back

The configured tab (`gid=1418038520`) was accessible through Google's CSV export when this app was prepared. The backend requires the workbook/tab to remain accessible to its runtime. If the sheet becomes private, provide a server-side authenticated Google Sheets API or Apps Script integration and grant that identity read access.

This implementation intentionally does not write to the sheet. Controlled write-back requires editor permission, an authenticated backend, and a field/validation policy; never expose its credentials in the browser. No sheet rows are modified by this app.

The importer preserves the A–AI column positions, skips blank-SKU rows, ignores AC, and keeps duplicate SKUs as independent records with their source row number. Unexpected status values are kept separate from Done, In-Process, and blank status.
