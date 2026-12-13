const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const { google } = require("googleapis");

const app = express();
app.use(require("./extraer"));
app.use(express.json({ limit: "10mb" }));
app.use(express.static(path.join(__dirname, "public")));

const TABLES = ["RECETAS", "DESPENSA", "MENU_SEMANAL"];
const configured = !!(
  process.env.GOOGLE_SPREADSHEET_ID &&
  process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
  process.env.GOOGLE_PRIVATE_KEY
);

let sheets;
if (configured) {
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"]
  });
  sheets = google.sheets({ version: "v4", auth });
}

async function ensureSheet(tab) {
  const meta = await sheets.spreadsheets.get({
    spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID
  });
  const exists = (meta.data.sheets || []).some(s => s.properties.title === tab);
  if (!exists) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID,
      requestBody: { requests: [{ addSheet: { properties: { title: tab } } }] }
    });
    await sheets.spreadsheets.values.update({
      spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID,
      range: `${tab}!A1:C1`,
      valueInputOption: "RAW",
      requestBody: { values: [["ID", "DATA_JSON", "ACTUALIZADO_EN"]] }
    });
  } else {
    const head = await sheets.spreadsheets.values.get({
      spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID,
      range: `${tab}!A1:C1`
    });
    if (!head.data.values || !head.data.values.length) {
      await sheets.spreadsheets.values.update({
        spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID,
        range: `${tab}!A1:C1`,
        valueInputOption: "RAW",
        requestBody: { values: [["ID", "DATA_JSON", "ACTUALIZADO_EN"]] }
      });
    }
  }
}

async function readTable(tab) {
  await ensureSheet(tab);
  const result = await sheets.spreadsheets.values.get({
    spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID,
    range: `${tab}!A2:C`
  });
  return (result.data.values || []).filter(r => r[0]).map(r => {
    try { return JSON.parse(r[1] || "{}"); } catch { return { id: r[0] }; }
  });
}

async function writeTable(tab, rows) {
  await ensureSheet(tab);
  // Protección adicional: conservar registros existentes que no vengan en la petición.
  // Así una lista incompleta o vacía no puede borrar toda la hoja.
  const existing = await readTable(tab);
  const merged = new Map();
  [...existing, ...rows].forEach(row => {
    if (!row || typeof row !== "object" || row.id == null) return;
    merged.set(String(row.id), row);
  });
  const safeRows = [...merged.values()];
  const values = [["ID", "DATA_JSON", "ACTUALIZADO_EN"],
    ...safeRows.map(row => [String(row.id), JSON.stringify(row), new Date().toISOString()])];
  // Actualizar en un solo paso; no se ejecuta un clear previo.
  await sheets.spreadsheets.values.update({
    spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID,
    range: `${tab}!A1:C${values.length}`,
    valueInputOption: "RAW",
    requestBody: { values }
  });
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    storage: configured ? "google-sheets" : "local-browser",
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY)
  });
});

app.get("/api/:table", async (req, res) => {
  const tab = req.params.table.toUpperCase();
  if (!TABLES.includes(tab)) return res.status(404).json({ error: "Tabla no válida" });
  if (!configured) return res.status(503).json({ error: "Google Sheets no está configurado" });
  try { res.json(await readTable(tab)); }
  catch (e) { console.error(e); res.status(500).json({ error: "No se pudo leer Google Sheets" }); }
});

app.put("/api/:table", async (req, res) => {
  const tab = req.params.table.toUpperCase();
  if (!TABLES.includes(tab)) return res.status(404).json({ error: "Tabla no válida" });
  if (!configured) return res.status(503).json({ error: "Google Sheets no está configurado" });
  if (!Array.isArray(req.body.rows)) return res.status(400).json({ error: "Se esperaba rows[]" });
  try { await writeTable(tab, req.body.rows); res.json({ ok: true, count: req.body.rows.length }); }
  catch (e) { console.error(e); res.status(500).json({ error: "No se pudo guardar en Google Sheets" }); }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Mi Cocina Inteligente disponible en http://localhost:${port}`);
  console.log(`Archivo de configuración: ${path.join(__dirname, ".env")}`);
  console.log(`Gemini: ${process.env.GEMINI_API_KEY ? "configurado" : "sin configurar"}`);
  console.log(`Google Sheets: ${configured ? "configurado" : "modo local"}`);
});
