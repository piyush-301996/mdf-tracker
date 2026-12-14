import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, AlertCircle, ArrowDown, ArrowUp, Boxes, CalendarDays, Check, CheckCircle2,
  ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Database, Download,
  FileText, Filter, Gauge, Layers3, LayoutDashboard, ListFilter,
  Maximize2, Menu, PackageCheck, PackageOpen, RefreshCw, Search, Settings2, X,
} from "lucide-react";
import {
  Cell, Pie, PieChart, ResponsiveContainer, Tooltip,
} from "recharts";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "all", label: "All SKU Records", icon: Layers3 },
  { id: "Done", label: "Done", icon: CheckCircle2 },
  { id: "In-Process", label: "In-Process", icon: Activity },
  { id: "Blank", label: "Blank Status", icon: CircleHelp },
  { id: "materials", label: "Material Tracking", icon: PackageOpen },
  { id: "boards", label: "Board Calculations", icon: Boxes },
  { id: "settings", label: "Settings", icon: Settings2 },
];
const PAGE_SIZE = 25;
const REFRESH_MS = 45000;
const MAIN_COLUMNS = [
  ["serial", "S/No"], ["orderDate", "Order Date"], ["division", "Division"], ["sku", "SKU"],
  ["po", "#PO"], ["requiredQuantity", "Required Quantity"], ["article", "Article"],
  ["material", "Material"], ["size", "Size"], ["requirements", "Requirements"],
  ["length", "L"], ["width", "W"], ["thickness", "T"], ["requiredDate", "Required Date"],
];
const STATUS_COLORS = { Done: "#2ca875", "In-Process": "#ef9b3d", Blank: "#a8b2c1" };
const MATERIAL_STAGES = [
  { key: "materialReceived", label: "Material Received", type: "received" },
  { key: "materialIssueDate", label: "Material Issued", type: "issued" },
];
const MACHINE_STAGES = [
  { key: "beamSawRough", label: "Beam Saw (Rough)", aliases: ["beam saw rough", "rough"] },
  { key: "hotPress", label: "Hot Press", aliases: ["hot press"] },
  { key: "beamSawFinal", label: "Beam Saw (Final)", aliases: ["beam saw final", "final saw"] },
  { key: "bandSaw", label: "Band Saw", aliases: ["band saw"] },
  { key: "copyShaper", label: "Copy Shaper", aliases: ["copy shaper"] },
  { key: "cnc", label: "CNC", aliases: ["cnc"] },
];
const DETAIL_FIELDS = [
  ["materialReceived", "Material Received"], ["materialIssueDate", "Material Issue Date"],
  ["materialIssueQuantity", "Material Issue Quantity"], ["beamSawRough", "Beam Saw (Rough)"],
  ["hotPress", "Hot Press"], ["beamSawFinal", "Beam Saw (Final)"], ["bandSaw", "Band Saw"],
  ["copyShaper", "Copy Shaper"], ["cnc", "CNC"], ["note", "Note"], ["route", "Route"],
  ["remarks", "Remarks"], ["status", "Status"],
];
const BOARD_FIELDS = [
  ["week", "Week"], ["pcsBoard84", "Pcs/Board (8×4)"], ["pcsBoard86", "Pcs/Board (8×6)"],
  ["boardsRequired84", "Boards Required (8×4)"], ["boardsRequired86", "Boards Required (8×6)"],
];
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));
const valueOf = (value) => String(value ?? "").trim();
const statusCategory = (value) => {
  const status = valueOf(value);
  if (status === "Done") return "Done";
  if (status === "In-Process") return "In-Process";
  if (!status) return "Blank";
  return "Other";
};
const isPresent = (value) => {
  const normalized = valueOf(value).toLowerCase();
  return normalized !== "" && !/^(?:n\/?a|no|pending|-)(?:\b|\s|\()/i.test(normalized);
};
const parseNumber = (value) => {
  const number = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(number) ? number : 0;
};
const parseDate = (value) => {
  const text = valueOf(value);
  if (!text) return null;
  const match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (match) {
    const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
    return new Date(year, Number(match[2]) - 1, Number(match[1]));
  }
  const short = text.match(/^(\d{1,2})[-\s]([A-Za-z]{3})$/);
  if (short) {
    const month = new Date(`${short[2]} 1, 2000`).getMonth();
    if (month >= 0) return new Date(new Date().getFullYear(), month, Number(short[1]));
  }
  const date = new Date(text);
  if (!Number.isNaN(date.getTime())) return date;
  return null;
};
const formatDate = (value) => {
  const date = parseDate(value);
  if (!date) return valueOf(value) || "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata",
  }).formatToParts(date);
  const day = parts.find((part) => part.type === "day")?.value;
  const month = parts.find((part) => part.type === "month")?.value.slice(0, 3);
  const year = parts.find((part) => part.type === "year")?.value;
  return `${day}-${month}-${year}`;
};
const escapeXml = (value) => String(value ?? "").replace(/[<>&'"]/g, (char) => ({
  "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;",
}[char]));
const formatTime = (date) => new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "medium",
}).format(date);
const isOverdue = (value) => {
  const date = parseDate(value);
  if (!date) return false;
  const due = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return due < today;
};

function App() {
  const [records, setRecords] = useState([]);
  const [headers, setHeaders] = useState([]);
  const [syncTime, setSyncTime] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState("dashboard");
  const [statusView, setStatusView] = useState(null);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ division: "", material: "", article: "", po: "", sku: "", dateFrom: "", dateTo: "" });
  const [sort, setSort] = useState({ key: "requiredDate", direction: "asc" });
  const [currentPage, setCurrentPage] = useState(1);
  const [boardExpanded, setBoardExpanded] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [now, setNow] = useState(new Date());
  const [tableFilterOpen, setTableFilterOpen] = useState(false);
  const searchInput = useRef(null);

  const refresh = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const response = await fetch("/api/records", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
      setRecords(Array.isArray(payload.records) ? payload.records : []);
      setHeaders(Array.isArray(payload.headers) ? payload.headers : []);
      setSyncTime(payload.syncedAt ? new Date(payload.syncedAt) : new Date());
      setError("");
    } catch (fetchError) {
      setError(fetchError.message || "Unable to connect to the Google Sheet.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const sync = window.setInterval(() => refresh(), REFRESH_MS);
    const clock = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      window.clearInterval(sync);
      window.clearInterval(clock);
    };
  }, [refresh]);

  useEffect(() => {
    const handleShortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      }
      if (event.key === "Escape" && selectedRecord) setSelectedRecord(null);
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [selectedRecord]);

  const stats = useMemo(() => {
    const categories = { Done: 0, "In-Process": 0, Blank: 0, Other: 0 };
    const quantities = { Done: 0, "In-Process": 0, Blank: 0, Other: 0 };
    for (const record of records) {
      const category = statusCategory(record.status);
      categories[category] += 1;
      quantities[category] += parseNumber(record.requiredQuantity);
    }
    return {
      categories,
      quantities,
      distinctSkus: new Set(records.map((record) => valueOf(record.sku)).filter(Boolean)).size,
      totalQty: records.reduce((sum, record) => sum + parseNumber(record.requiredQuantity), 0),
      materialReceived: records.filter((record) => isPresent(record.materialReceived)).length,
      materialIssued: records.filter((record) => isPresent(record.materialIssueDate) || isPresent(record.materialIssueQuantity)).length,
    };
  }, [records]);

  const currentPageRows = useMemo(() => {
    let rows = records;
    if (page === "Done" || page === "In-Process" || page === "Blank") rows = rows.filter((record) => statusCategory(record.status) === page);
    if (page === "materials") rows = rows.filter((record) => isPresent(record.materialReceived) || isPresent(record.materialIssueDate) || isPresent(record.materialIssueQuantity));
    if (page === "boards") rows = rows.filter((record) => BOARD_FIELDS.some(([key]) => isPresent(record[key])));
    if (statusView) rows = rows.filter((record) => statusCategory(record.status) === statusView);

    const query = search.trim().toLowerCase();
    if (query) rows = rows.filter((record) => Object.values(record).some((value) => String(value ?? "").toLowerCase().includes(query)));
    if (filters.division) rows = rows.filter((record) => valueOf(record.division) === filters.division);
    if (filters.material) rows = rows.filter((record) => valueOf(record.material) === filters.material);
    if (filters.article) rows = rows.filter((record) => valueOf(record.article) === filters.article);
    if (filters.po) rows = rows.filter((record) => valueOf(record.po).toLowerCase().includes(filters.po.toLowerCase()) || valueOf(record.secondaryPO).toLowerCase().includes(filters.po.toLowerCase()));
    if (filters.sku) rows = rows.filter((record) => valueOf(record.sku).toLowerCase().includes(filters.sku.toLowerCase()));
    if (filters.dateFrom || filters.dateTo) {
      rows = rows.filter((record) => {
        const date = parseDate(record.requiredDate);
        if (!date) return false;
        const from = filters.dateFrom ? new Date(`${filters.dateFrom}T00:00:00`) : null;
        const to = filters.dateTo ? new Date(`${filters.dateTo}T23:59:59`) : null;
        return (!from || date >= from) && (!to || date <= to);
      });
    }

    return [...rows].sort((a, b) => {
      const left = valueOf(a[sort.key]);
      const right = valueOf(b[sort.key]);
      if (sort.key === "orderDate" || sort.key === "requiredDate") {
        const leftDate = parseDate(left);
        const rightDate = parseDate(right);
        if (!leftDate && rightDate) return 1;
        if (leftDate && !rightDate) return -1;
        if (leftDate && rightDate) {
          const dateComparison = leftDate.getTime() - rightDate.getTime();
          return sort.direction === "asc" ? dateComparison : -dateComparison;
        }
      }
      const leftNumber = Number(left.replace(/,/g, ""));
      const rightNumber = Number(right.replace(/,/g, ""));
      const comparison = left && right && Number.isFinite(leftNumber) && Number.isFinite(rightNumber)
        ? leftNumber - rightNumber
        : left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
      return sort.direction === "asc" ? comparison : -comparison;
    });
  }, [records, page, statusView, search, filters, sort]);

  useEffect(() => setCurrentPage(1), [page, statusView, search, filters]);
  const pageCount = Math.max(1, Math.ceil(currentPageRows.length / PAGE_SIZE));
  const visibleRows = currentPageRows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const tableColumns = page === "boards"
    ? [...MAIN_COLUMNS, ...BOARD_FIELDS, ["secondaryPO", "Secondary #PO"]]
    : page === "materials"
      ? [...MAIN_COLUMNS, ["materialReceived", "Material Received"], ["materialIssueDate", "Material Issue Date"], ["materialIssueQuantity", "Material Issue Quantity"]]
      : MAIN_COLUMNS;

  const openStatus = (status) => {
    setPage("all");
    setStatusView(status);
    setSearch("");
    setMobileNav(false);
  };
  const navigate = (id) => {
    setStatusView(null);
    setPage(id);
    setSearch("");
    setMobileNav(false);
  };
  const toggleSort = (key) => setSort((old) => ({
    key,
    direction: old.key === key && old.direction === "asc" ? "desc" : "asc",
  }));
  const clearFilters = () => {
    setSearch("");
    setFilters({ division: "", material: "", article: "", po: "", sku: "", dateFrom: "", dateTo: "" });
  };
  const exportExcel = () => {
    const columns = [...MAIN_COLUMNS, ...DETAIL_FIELDS, ...BOARD_FIELDS, ["secondaryPO", "Secondary #PO"]];
    const header = columns.map(([, label]) => `<Cell><Data ss:Type="String">${escapeXml(label)}</Data></Cell>`).join("");
    const body = currentPageRows.map((record) => {
      const cells = columns.map(([key]) => {
        const value = valueOf(record[key]);
        const numeric = key === "requiredQuantity" && value && Number.isFinite(parseNumber(value));
        return `<Cell><Data ss:Type="${numeric ? "Number" : "String"}">${escapeXml(numeric ? parseNumber(value) : value)}</Data></Cell>`;
      }).join("");
      return `<Row>${cells}</Row>`;
    }).join("");
    const workbook = `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="MDF Tracker"><Table><Row>${header}</Row>${body}</Table></Worksheet></Workbook>`;
    const blob = new Blob([workbook], { type: "application/vnd.ms-excel;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `mdf-tracker-${new Date().toISOString().slice(0, 10)}.xls`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exportPdf = (record) => {
    const fields = [...MAIN_COLUMNS, ...DETAIL_FIELDS, ...BOARD_FIELDS];
    const html = fields.map(([key, label]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(record[key] || "—")}</td></tr>`).join("");
    const printWindow = window.open("", "_blank", "width=900,height=700");
    if (!printWindow) {
      setError("Allow pop-ups to export a SKU detail as PDF.");
      return;
    }
    printWindow.opener = null;
    printWindow.document.write(`<!doctype html><html><head><title>MDF Tracker - ${escapeHtml(record.sku)}</title><style>body{font:14px Arial,sans-serif;color:#142235;padding:28px}h1{font-size:22px;margin:0 0 4px}p{color:#607085;margin:0 0 20px}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:8px 10px;border:1px solid #dfe5ec}th{width:32%;background:#f3f6fa}@media print{body{padding:0}}</style></head><body><h1>MDF Tracker — SKU ${escapeHtml(record.sku)}</h1><p>CL Gupta Exports Ltd. · Machine Shop · Sheet row ${escapeHtml(record.sheetRow)}</p><table>${html}</table><script>window.onload=()=>window.print();</script></body></html>`);
    printWindow.document.close();
  };
  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      setError("Fullscreen mode is not available in this browser.");
    }
  };

  const activeLabel = statusView
    ? `${statusView} records`
    : ({ dashboard: "Overview", all: "All SKU Records", materials: "Material Tracking", boards: "Board Calculations", settings: "Settings", Done: "Done Records", "In-Process": "In-Process Records", Blank: "Blank Status Records" }[page] || "Overview");
  const isTablePage = page !== "dashboard" && page !== "settings";
  const chartData = ["Done", "In-Process", "Blank"].map((name) => ({ name, value: stats.categories[name] }));

  return (
    <div className="app-shell">
      {mobileNav && <button className="mobile-backdrop" onClick={() => setMobileNav(false)} aria-label="Close navigation" />}
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><span>M</span><i /></div>
          <div><strong>MDF<span>TRACKER</span></strong><small>MT / WA / GL</small></div>
          <button className="sidebar-close" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        <div className="company-label">CL GUPTA EXPORTS LTD.<br /><span>WOOD FURNITURE · MACHINE SHOP</span></div>
        <div className="nav-caption">WORKSPACE</div>
        <nav className="nav-list" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const selected = id === "dashboard" ? page === id && !statusView : id === page && !statusView;
            return (
              <button key={id} className={`nav-item ${selected ? "nav-active" : ""}`} onClick={() => navigate(id)}>
                <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
                {id === "all" && <span className="nav-count">{records.length}</span>}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-footer">
          <div className="live-dot" /> <span>Live sheet connection</span>
          <small>Auto-sync every 45 seconds</small>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu size={20} /></button>
            <div className="breadcrumb"><span>Machine Shop</span><ChevronRight size={14} /><strong>{activeLabel}</strong></div>
          </div>
          <div className="topbar-actions">
            <div className="top-time"><CalendarDays size={15} /><span>{formatTime(now)} <small>IST</small></span></div>
            <button className={`button button-refresh ${refreshing ? "is-refreshing" : ""}`} onClick={() => refresh(true)} disabled={refreshing} title="Fetch latest Google Sheet data">
              <RefreshCw size={15} className={refreshing ? "spin" : ""} /><span>{refreshing ? "Syncing" : "Refresh"}</span>
            </button>
            <button className="icon-button fullscreen-button" onClick={toggleFullscreen} title="Toggle full screen" aria-label="Toggle full screen"><Maximize2 size={17} /></button>
          </div>
        </header>

        <section className="workspace">
          <div className="page-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> MDF OPERATIONS CONTROL</div>
              <h1>{activeLabel}</h1>
              <p>{page === "dashboard" ? "Material requirements and production progress at a glance." : page === "settings" ? "Connection, source and synchronization information." : `Live production records · ${currentPageRows.length.toLocaleString("en-IN")} matching ${currentPageRows.length === 1 ? "record" : "records"}`}</p>
            </div>
            <div className="sync-status">
              <span className={error ? "sync-indicator sync-error" : "sync-indicator"} />
              <div><small>{error ? "SYNC ISSUE" : "LAST SYNCHRONIZED"}</small><strong>{syncTime ? formatTime(syncTime) : "Waiting for first sync"}</strong></div>
            </div>
          </div>

          {error && <div className="error-banner"><AlertCircle size={17} /><span>{error}</span><button onClick={() => refresh(true)}>Retry</button></div>}
          {loading && records.length === 0 ? (
            <div className="loading-state"><div className="loader" /><strong>Connecting to Google Sheets</strong><span>Loading the latest machine shop records…</span></div>
          ) : (
            <>
              {page === "dashboard" && !statusView && (
                <>
                  <section className="kpi-grid" aria-label="Key performance indicators">
                    <KpiCard label="Total SKUs" value={stats.distinctSkus} meta={`${records.length} production records`} icon={Layers3} accent="blue" onClick={() => navigate("all")} />
                    <KpiCard label="Required Quantity" value={stats.totalQty} meta="Total pieces across records" icon={Gauge} accent="navy" />
                    <KpiCard label="Done" value={stats.categories.Done} meta={`${stats.quantities.Done.toLocaleString("en-IN")} pcs required`} icon={CheckCircle2} accent="green" onClick={() => openStatus("Done")} />
                    <KpiCard label="In-Process" value={stats.categories["In-Process"]} meta={`${stats.quantities["In-Process"].toLocaleString("en-IN")} pcs required`} icon={Activity} accent="orange" onClick={() => openStatus("In-Process")} />
                    <KpiCard label="Blank Status" value={stats.categories.Blank} meta={`${stats.quantities.Blank.toLocaleString("en-IN")} pcs required`} icon={CircleHelp} accent="grey" onClick={() => openStatus("Blank")} />
                    <KpiCard label="Material Received" value={stats.materialReceived} meta="Records with material received" icon={PackageCheck} accent="teal" onClick={() => navigate("materials")} />
                    <KpiCard label="Material Issued" value={stats.materialIssued} meta="Records with issue details" icon={PackageOpen} accent="purple" onClick={() => navigate("materials")} />
                  </section>
                  <section className="analytics-row">
                    <div className="panel analytics-panel">
                      <PanelTitle eyebrow="ORDER STATUS" title="Status Analytics" detail="Select a segment to inspect records" />
                      <div className="chart-layout">
                        <div className="donut-wrap">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie data={chartData} dataKey="value" nameKey="name" innerRadius="68%" outerRadius="92%" paddingAngle={3} stroke="none" onClick={(entry) => openStatus(entry.name)} style={{ cursor: "pointer" }}>
                                {chartData.map((item) => <Cell key={item.name} fill={STATUS_COLORS[item.name]} />)}
                              </Pie>
                              <Tooltip formatter={(value, name) => [Number(value).toLocaleString("en-IN"), name]} contentStyle={{ backgroundColor: "#172438", borderRadius: 10, border: "1px solid #31445f", color: "#e7effa", fontSize: 12, boxShadow: "0 8px 24px #00000055" }} />
                            </PieChart>
                          </ResponsiveContainer>
                          <div className="donut-center"><strong>{records.length.toLocaleString("en-IN")}</strong><span>RECORDS</span></div>
                        </div>
                        <div className="legend-list">
                          {["Done", "In-Process", "Blank"].map((status) => (
                            <button key={status} className="legend-item" onClick={() => openStatus(status)}>
                              <span className="legend-name"><i style={{ backgroundColor: STATUS_COLORS[status] }} />{status}</span>
                              <strong>{stats.categories[status].toLocaleString("en-IN")}<small>{records.length ? `${Math.round(stats.categories[status] * 100 / records.length)}%` : "0%"}</small></strong>
                            </button>
                          ))}
                          {stats.categories.Other > 0 && <div className="unexpected-status"><span>Other status values</span><strong>{stats.categories.Other.toLocaleString("en-IN")}</strong></div>}
                        </div>
                      </div>
                    </div>
                    <div className="panel status-summary">
                      <PanelTitle eyebrow="PRODUCTION SUMMARY" title="Status breakdown" detail="Quantity totals by exact sheet status" />
                      <div className="summary-list">
                        {["Done", "In-Process", "Blank"].map((status) => (
                          <button key={status} className="summary-row" onClick={() => openStatus(status)}>
                            <span className={`summary-icon summary-${status.toLowerCase().replace("-", "")}`}>{status === "Done" ? <Check size={16} /> : status === "In-Process" ? <Activity size={16} /> : <CircleHelp size={16} />}</span>
                            <span className="summary-label"><strong>{status}</strong><small>{stats.categories[status]} {stats.categories[status] === 1 ? "record" : "records"}</small></span>
                            <span className="summary-qty">{stats.quantities[status].toLocaleString("en-IN")}<small>pcs</small></span>
                            <ChevronRight size={16} className="summary-arrow" />
                          </button>
                        ))}
                      </div>
                      {stats.categories.Other > 0 && <div className="other-note"><AlertCircle size={14} /> {stats.categories.Other} records have other status values; they are not classified as blank.</div>}
                    </div>
                  </section>
                </>
              )}

              {page === "settings" && !statusView ? (
                <SettingsView headers={headers} syncTime={syncTime} records={records} connectionError={error} onRefresh={() => refresh(true)} />
              ) : (
                <section className="panel table-panel">
                  <div className="table-heading">
                    <div>
                      <PanelTitle eyebrow={statusView ? "STATUS DETAIL" : page === "dashboard" ? "LIVE PRODUCTION REGISTER" : "RECORD REGISTER"} title={page === "dashboard" ? "SKU Records" : statusView ? `${statusView} Status` : activeLabel} detail={page === "dashboard" ? "Primary production records from columns A–N" : "Search, filter and open a SKU for its complete history"} />
                    </div>
                    <div className="table-tools">
                      <label className="search-field"><Search size={16} /><input ref={searchInput} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search SKU, PO, article…" aria-label="Search records" /><kbd>CTRL K</kbd></label>
                      <button className={`button button-secondary ${tableFilterOpen ? "button-selected" : ""}`} onClick={() => setTableFilterOpen((open) => !open)}><Filter size={15} />Filters</button>
                      <button className="button button-primary" onClick={exportExcel}><Download size={15} /><span>Export</span></button>
                    </div>
                  </div>
                  {tableFilterOpen && <FilterBar records={records} filters={filters} setFilters={setFilters} clearFilters={clearFilters} />}
                  <div className="table-overflow">
                    <table className="records-table">
                      <thead><tr>
                        {tableColumns.map(([key, label]) => (
                          <th key={key} className={key === "sku" ? "sku-column" : ""}>
                            <button className="sort-button" onClick={() => toggleSort(key)}>{label}{sort.key === key && (sort.direction === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button>
                          </th>
                        ))}
                      </tr></thead>
                      <tbody>
                        {visibleRows.map((record) => (
                          <tr key={record.sheetRow}>
                            {tableColumns.map(([key]) => {
                              const overdue = key === "requiredDate" && statusCategory(record.status) !== "Done" && isOverdue(record.requiredDate);
                              const className = key === "sku" ? "sku-cell" : key === "serial" ? "muted-cell" : key === "requiredQuantity" ? "quantity-cell" : key === "article" ? "article-cell" : key === "requirements" ? "requirements-cell" : overdue ? "overdue-cell" : "";
                              let value = record[key] || "—";
                              if (key === "sku") return <td key={key} className={className}><button onClick={() => { setSelectedRecord(record); setBoardExpanded(false); }}>{record.sku}<ChevronRight size={13} /></button></td>;
                              if (key === "division") return <td key={key}><span className="division-tag">{value}</span></td>;
                              if (key === "orderDate" || key === "requiredDate") value = formatDate(record[key]);
                              if (key === "serial") value = record.serial || record.sheetRow;
                              if (key === "requiredQuantity" && record.requiredQuantity) value = parseNumber(record.requiredQuantity).toLocaleString("en-IN");
                              return <td key={key} className={className}>{value}{overdue && <span className="overdue-label">OVERDUE</span>}</td>;
                            })}
                          </tr>
                        ))}
                        {visibleRows.length === 0 && <tr><td colSpan={tableColumns.length}><EmptyState query={search} onClear={clearFilters} /></td></tr>}
                      </tbody>
                    </table>
                  </div>
                  <div className="table-footer">
                    <span>Showing <strong>{currentPageRows.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0}–{Math.min(currentPage * PAGE_SIZE, currentPageRows.length)}</strong> of <strong>{currentPageRows.length}</strong> records · source rows retained</span>
                    <div className="pagination">
                      <button disabled={currentPage <= 1} onClick={() => setCurrentPage((value) => Math.max(1, value - 1))} aria-label="Previous page"><ChevronLeft size={17} /></button>
                      <span>Page <strong>{currentPage}</strong> of <strong>{pageCount}</strong></span>
                      <button disabled={currentPage >= pageCount} onClick={() => setCurrentPage((value) => Math.min(pageCount, value + 1))} aria-label="Next page"><ChevronRight size={17} /></button>
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
          <footer className="workspace-footer"><span>CL Gupta Exports Ltd. <i>·</i> Wood Furniture — Machine Shop</span><span>Google Sheets is the source of truth <Database size={13} /></span></footer>
        </section>
      </main>
      {selectedRecord && <DetailPanel record={selectedRecord} onClose={() => setSelectedRecord(null)} boardExpanded={boardExpanded} setBoardExpanded={setBoardExpanded} onExport={() => exportPdf(selectedRecord)} />}
    </div>
  );
}

function KpiCard({ label, value, meta, icon: Icon, accent, onClick }) {
  const body = <><div className={`kpi-icon kpi-${accent}`}><Icon size={18} strokeWidth={1.9} /></div><div className="kpi-content"><span>{label}</span><strong>{Number(value || 0).toLocaleString("en-IN")}</strong><small>{meta}</small></div>{onClick && <ChevronRight size={15} className="kpi-arrow" />}</>;
  return onClick ? <button className={`kpi-card kpi-clickable kpi-accent-${accent}`} onClick={onClick}>{body}</button> : <div className={`kpi-card kpi-accent-${accent}`}>{body}</div>;
}

function PanelTitle({ eyebrow, title, detail }) {
  return <div className="panel-title"><span>{eyebrow}</span><h2>{title}</h2><p>{detail}</p></div>;
}

function FilterBar({ records, filters, setFilters, clearFilters }) {
  const options = (key) => [...new Set(records.map((record) => valueOf(record[key])).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const update = (key, value) => setFilters((old) => ({ ...old, [key]: value }));
  return (
    <div className="filter-bar">
      <div className="filter-field"><label>Division</label><select value={filters.division} onChange={(event) => update("division", event.target.value)}><option value="">All divisions</option>{options("division").map((value) => <option key={value}>{value}</option>)}</select></div>
      <div className="filter-field"><label>Material</label><select value={filters.material} onChange={(event) => update("material", event.target.value)}><option value="">All materials</option>{options("material").map((value) => <option key={value}>{value}</option>)}</select></div>
      <div className="filter-field"><label>Article</label><select value={filters.article} onChange={(event) => update("article", event.target.value)}><option value="">All articles</option>{options("article").map((value) => <option key={value}>{value}</option>)}</select></div>
      <div className="filter-field"><label>PO number</label><input value={filters.po} onChange={(event) => update("po", event.target.value)} placeholder="Search PO" /></div>
      <div className="filter-field"><label>SKU</label><input value={filters.sku} onChange={(event) => update("sku", event.target.value)} placeholder="Search SKU" /></div>
      <div className="filter-field"><label>Required date from</label><input type="date" value={filters.dateFrom} onChange={(event) => update("dateFrom", event.target.value)} /></div>
      <div className="filter-field"><label>Required date to</label><input type="date" value={filters.dateTo} onChange={(event) => update("dateTo", event.target.value)} /></div>
      <button className="clear-filter" onClick={clearFilters}>Clear filters</button>
    </div>
  );
}

function EmptyState({ query, onClear }) {
  return <div className="empty-state"><div className="empty-icon"><ListFilter size={21} /></div><strong>{query ? "No matching records" : "No records to display"}</strong><span>{query ? "Try a different search or remove filters." : "There are no rows matching this view."}</span>{query && <button onClick={onClear}>Clear search and filters</button>}</div>;
}

function SettingsView({ headers, syncTime, records, connectionError, onRefresh }) {
  const expectedHeaders = ["S/No", "Order Date (Update on sheet)", "Division", "SKU", "#PO", "Required Quantity", "Article", "Material", "Size", "Requirements", "L", "W", "T", "Required Date", "Material Received", "Material Issue Date", "Material Issue Quantity", "Beam Saw (Rough)", "Hot press", "Beam Saw (Final)", "Band Saw", "Copy Shaper", "CNC", "Note", "Route", "Remarks", "Status", "Team", "", "#PO", "Week", "No. of Pcs/Board Calculations (8x4)", "No. of Pcs/Board Calculations (8x6)", "No. of boards Req. (8x4)", "No. of boards Req. (8x6)"];
  return (
    <section className="settings-grid">
      <div className="panel settings-card">
        <PanelTitle eyebrow="DATA SOURCE" title="Google Sheets connection" detail="Read-only live connection to the configured workbook" />
        <div className="connection-card"><div className="connection-icon"><Database size={19} /></div><div><strong>Google Sheets CSV export</strong><span>Sheet ID and tab are configured on the backend</span></div><span className={`connection-live ${connectionError ? "connection-error" : ""}`}><i />{connectionError ? "Unavailable" : "Connected"}</span></div>
        <div className="settings-list">
          <div><span>Sheet tab ID</span><strong>1418038520</strong></div>
          <div><span>Synchronization</span><strong>Automatic · every 45 seconds</strong></div>
          <div><span>Last successful sync</span><strong>{syncTime ? formatTime(syncTime) : "Not synchronized yet"}</strong></div>
          <div><span>Production records loaded</span><strong>{records.length.toLocaleString("en-IN")}</strong></div>
          <div><span>Write access</span><strong>Read-only · no sheet edits are performed</strong></div>
        </div>
        <div className="settings-actions"><button className="button button-primary" onClick={onRefresh}><RefreshCw size={15} />Sync now</button><a className="button button-secondary" href="https://docs.google.com/spreadsheets/d/1YwDOWgbax_kakaGL3DSYGnlnVriVpwkteN-hKy9trgw/edit?gid=1418038520#gid=1418038520" target="_blank" rel="noreferrer">Open Google Sheet <ChevronRight size={15} /></a></div>
        <div className="setup-note"><AlertCircle size={16} /><span>Sheet is currently readable by CSV export. To enable controlled write-back later, configure an authenticated Apps Script or Google Sheets API backend with editor permission; do not put credentials in the browser.</span></div>
      </div>
      <div className="panel schema-card">
        <PanelTitle eyebrow="SCHEMA CHECK" title="Column mapping" detail="Header row from the live sheet" />
        <div className="schema-list">{expectedHeaders.map((expected, index) => {
          if (index === 28) return <div className="schema-item schema-blank" key="AC"><span>AC</span><strong>Ignored blank column</strong><i>—</i></div>;
          const actual = headers[index] ?? "";
          const matches = expected.toLowerCase() === actual.toLowerCase();
          return <div className={`schema-item ${matches ? "" : "schema-mismatch"}`} key={index}><span>{index < 26 ? String.fromCharCode(65 + index) : `A${String.fromCharCode(65 + index - 26)}`}</span><strong>{actual || expected || "Blank"}</strong><i>{matches ? "✓" : "Check"}</i></div>;
        })}</div>
        <div className="schema-note"><CheckCircle2 size={15} /> Column positions are preserved; blank AC is skipped. Duplicate SKUs remain separate by Google Sheet row.</div>
      </div>
    </section>
  );
}

function DetailPanel({ record, onClose, boardExpanded, setBoardExpanded, onExport }) {
  const route = valueOf(record.route).toLowerCase();
  const stages = [
    ...MATERIAL_STAGES,
    ...MACHINE_STAGES.filter((stage) => isPresent(record[stage.key]) || stage.aliases.some((alias) => route.includes(alias))),
  ];
  const isStageComplete = (stage) => {
    if (stage.type === "received") return isPresent(record.materialReceived);
    if (stage.type === "issued") return isPresent(record.materialIssueDate) || isPresent(record.materialIssueQuantity);
    return isPresent(record[stage.key]);
  };
  const completed = stages.filter(isStageComplete).length;
  const percent = stages.length ? Math.round(completed / stages.length * 100) : 0;
  const mainDetails = [
    ["Division", record.division], ["Order Date", formatDate(record.orderDate)],
    ["#PO", record.po], ["Required Quantity", record.requiredQuantity],
    ["Article", record.article], ["Material", record.material],
    ["Size", record.size], ["Required Date", formatDate(record.requiredDate)],
  ];
  return (
    <>
      <button className="detail-backdrop" onClick={onClose} aria-label="Close SKU details" />
      <aside className="detail-panel" role="dialog" aria-modal="true" aria-label={`Details for SKU ${record.sku}`}>
        <div className="detail-header">
          <div><span className="detail-eyebrow">SKU MASTER RECORD · SHEET ROW {record.sheetRow}</span><h2>{record.sku}</h2><p>{record.article || "Article not specified"} <i>·</i> {record.division || "Division not specified"}</p></div>
          <button className="icon-button" onClick={onClose} aria-label="Close details"><X size={19} /></button>
        </div>
        <div className="detail-actions"><button className="button button-secondary" onClick={onExport}><FileText size={15} />Print / Save PDF</button><span className={`status-pill status-${statusCategory(record.status).toLowerCase().replace("-", "")}`}>{record.status || "Blank status"}</span></div>
        <div className="detail-scroll">
          <section className="detail-section">
            <div className="detail-section-title"><span className="section-index">01</span><div><h3>Order overview</h3><p>Primary sheet fields · columns A–N</p></div></div>
            <div className="detail-overview">{mainDetails.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value || "—"}</strong></div>)}</div>
          </section>
          <section className="detail-section">
            <div className="detail-section-title"><span className="section-index">02</span><div><h3>Production progress</h3><p>Progress based on route and actual sheet values</p></div></div>
            <div className="progress-overview"><div className="progress-track"><span style={{ width: `${percent}%` }} /></div><strong>{percent}%</strong><small>{completed} of {stages.length} tracked stages complete</small></div>
            {route && <div className="route-line"><span>ROUTE</span>{record.route}</div>}
            <div className="stage-list">{stages.map((stage, index) => {
              const done = isStageComplete(stage);
              return <div key={stage.key} className={`stage-item ${done ? "stage-done" : ""}`}><div className="stage-rail"><span>{done ? <Check size={12} /> : String(index + 1).padStart(2, "0")}</span>{index < stages.length - 1 && <i />}</div><div className="stage-copy"><strong>{stage.label}</strong><small>{done ? record[stage.key] || "Recorded" : "Awaiting update"}</small></div><span className={`stage-badge ${done ? "badge-done" : "badge-pending"}`}>{done ? "Complete" : "Pending"}</span></div>;
            })}</div>
          </section>
          <section className="detail-section">
            <div className="detail-section-title"><span className="section-index">03</span><div><h3>Material & production details</h3><p>Sheet fields · columns O–AA</p></div></div>
            <div className="detail-fields">{DETAIL_FIELDS.map(([key, label]) => <div key={key}><span>{label}</span><strong>{record[key] || "—"}</strong></div>)}</div>
          </section>
          <section className="detail-section board-section">
            <button className="show-more-button" onClick={() => setBoardExpanded((expanded) => !expanded)} aria-expanded={boardExpanded}>
              <span><span className="section-index">04</span><span><strong>Board calculations</strong><small>Week and board yield · columns AE–AI</small></span></span><ChevronDown size={18} className={boardExpanded ? "chevron-open" : ""} />
            </button>
            {boardExpanded && <div className="board-content">
              <div className="detail-fields board-fields">{BOARD_FIELDS.map(([key, label]) => <div key={key}><span>{label}</span><strong>{record[key] || "—"}</strong></div>)}</div>
              <div className="secondary-po"><span>Secondary #PO · column AD</span><strong>{record.secondaryPO || "—"}</strong></div>
            </div>}
          </section>
          <div className="source-row"><Database size={14} /><span>Source: Google Sheet row {record.sheetRow}</span><span>Last sync: live</span></div>
        </div>
      </aside>
    </>
  );
}

export default App;
