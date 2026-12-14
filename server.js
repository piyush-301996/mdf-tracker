import express from "express";
import { parse } from "csv-parse/sync";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const port = Number(process.env.PORT || 3001);
const sheetId = process.env.GOOGLE_SHEET_ID || "1YwDOWgbax_kakaGL3DSYGnlnVriVpwkteN-hKy9trgw";
const sheetGid = process.env.GOOGLE_SHEET_GID || "1418038520";
const sheetUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=csv&gid=${encodeURIComponent(sheetGid)}`;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const fields = [
  "serial", "orderDate", "division", "sku", "po", "requiredQuantity", "article", "material",
  "size", "requirements", "length", "width", "thickness", "requiredDate", "materialReceived",
  "materialIssueDate", "materialIssueQuantity", "beamSawRough", "hotPress", "beamSawFinal",
  "bandSaw", "copyShaper", "cnc", "note", "route", "remarks", "status", "team",
  "blankAC", "secondaryPO", "week", "pcsBoard84", "pcsBoard86", "boardsRequired84", "boardsRequired86",
];

const expectedHeaders = [
  "S/No", "Order Date (Update on sheet)", "Division", "SKU", "#PO", "Required Quantity",
  "Article", "Material", "Size", "Requirements", "L", "W", "T", "Required Date",
  "Material Received", "Material Issue Date", "Material Issue Quantity", "Beam Saw (Rough)",
  "Hot press", "Beam Saw (Final)", "Band Saw", "Copy Shaper", "CNC", "Note", "Route",
  "Remarks", "Status", "Team", "", "#PO", "Week", "No. of Pcs/Board Calculations (8x4)",
  "No. of Pcs/Board Calculations (8x6)", "No. of boards Req. (8x4)", "No. of boards Req. (8x6)",
];
const columnName = (index) => {
  let number = index + 1;
  let name = "";
  while (number > 0) {
    const remainder = (number - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    number = Math.floor((number - 1) / 26);
  }
  return name;
};

app.get("/api/records", async (_req, res) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(sheetUrl, {
      signal: controller.signal,
      headers: { Accept: "text/csv" },
    });
    if (!response.ok) {
      throw new Error(`Google Sheets returned HTTP ${response.status}`);
    }

    const csv = await response.text();
    const rows = parse(csv, { bom: true, relax_column_count: true, skip_empty_lines: false });
    if (rows.length === 0 || rows[0].length < 35) {
      throw new Error("The sheet export does not contain the expected A–AI columns.");
    }

    const headers = rows[0].map((value) => String(value ?? "").trim());
    const headerMismatches = expectedHeaders.flatMap((expected, index) => {
      if (index === 28) return [];
      const actual = (headers[index] || "").replace(/\s+/g, " ").toLowerCase();
      const expectedNormalized = expected.replace(/\s+/g, " ").toLowerCase();
      return actual === expectedNormalized ? [] : [`${columnName(index)}: expected "${expected}", received "${headers[index] || "blank"}"`];
    });
    if (headerMismatches.length > 0) {
      throw new Error(`Google Sheet column mapping changed: ${headerMismatches.join("; ")}`);
    }

    const records = rows.slice(1).flatMap((cells, index) => {
      const values = fields.reduce((result, field, column) => {
        result[field] = String(cells[column] ?? "").trim();
        return result;
      }, {});
      if (!values.sku) return [];
      return [{ ...values, sheetRow: index + 2 }];
    });

    res.set("Cache-Control", "no-store");
    res.json({
      records,
      headers,
      missingHeaders: [],
      syncedAt: new Date().toISOString(),
      source: "google-sheets-csv",
    });
  } catch (error) {
    const message = error.name === "AbortError"
      ? "Timed out while fetching the Google Sheet."
      : error.message || "Unable to fetch the Google Sheet.";
    console.error(`[sheet-sync] ${message}`);
    res.status(502).json({ error: message });
  } finally {
    clearTimeout(timeout);
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true }));

const builtIndex = path.join(__dirname, "dist", "index.html");
if (existsSync(builtIndex)) {
  app.use(express.static(path.join(__dirname, "dist")));
  app.get("*", (_req, res) => res.sendFile(builtIndex));
}

app.listen(port, () => {
  console.log(`MDF Tracker API listening on http://localhost:${port}`);
});
