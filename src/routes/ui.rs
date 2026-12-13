use axum::response::Html;

/// Embedded dark Windows 11 Fluent test dashboard served at `GET /` with zero external dependencies.
const FLUENT_UI_HTML: &str = r##"<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>StreamShop — Market Fiyat &amp; Kampanya Gateway</title>
  <style>
    :root {
      /* Windows 11 Dark Fluent Palette */
      --mica-bg: #1c1c1c;
      --mica-alt: #202020;
      --layer-card: #272727;
      --layer-elevated: #2d2d2d;
      --layer-control: rgba(255, 255, 255, 0.055);
      --layer-control-hover: rgba(255, 255, 255, 0.085);
      --stroke-surface: rgba(255, 255, 255, 0.075);
      --stroke-control: rgba(255, 255, 255, 0.11);
      --stroke-control-bottom: rgba(255, 255, 255, 0.24);
      --text-primary: #ffffff;
      --text-secondary: #cfcfcf;
      --text-tertiary: #9e9e9e;
      --accent: #60cdff;
      --accent-hover: #74d4ff;
      --accent-text: #000000;
      --accent-soft: rgba(96, 205, 255, 0.14);
      --accent-stroke: rgba(96, 205, 255, 0.42);
      --success: #6ccb5f;
      --success-soft: rgba(108, 203, 95, 0.14);
      --success-stroke: rgba(108, 203, 95, 0.36);
      --caution: #fce100;
      --caution-soft: rgba(252, 225, 0, 0.12);
      --caution-stroke: rgba(252, 225, 0, 0.34);
      --critical: #ff99a4;
      --critical-soft: rgba(255, 153, 164, 0.14);
      --migros: #ff7a1a;
      --carrefour: #4da3ff;
      --sok: #f5c518;
      --a101: #2dd4bf;
      --bim: #ef4444;
      --tarim: #22c55e;
      --mf: #6ccb5f;
      --radius-lg: 8px;
      --radius-md: 6px;
      --radius-sm: 4px;
      --shadow-flyout: 0 8px 24px rgba(0, 0, 0, 0.42);
      --font-ui: "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif;
      --font-mono: "Cascadia Code", Consolas, ui-monospace, monospace;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: var(--font-ui);
      background:
        radial-gradient(900px 420px at 12% -10%, rgba(96, 205, 255, 0.08), transparent 60%),
        radial-gradient(760px 380px at 90% 0%, rgba(108, 203, 95, 0.05), transparent 60%),
        var(--mica-bg);
      color: var(--text-primary);
      min-height: 100vh;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }

    .shell {
      max-width: 1240px;
      margin: 0 auto;
      padding: 20px 20px 48px;
    }

    /* Fluent Title Bar */
    .titlebar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      margin-bottom: 18px;
      padding: 14px 18px;
      background: var(--layer-card);
      border: 1px solid var(--stroke-surface);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-flyout);
    }

    .app-identity {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .app-glyph {
      width: 38px;
      height: 38px;
      border-radius: var(--radius-md);
      background: linear-gradient(145deg, #60cdff, #0078d4);
      color: #001424;
      display: grid;
      place-items: center;
      font-weight: 800;
      font-size: 16px;
      letter-spacing: -0.03em;
      flex-shrink: 0;
    }

    .app-title {
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.01em;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .pill-version {
      font-size: 11px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--accent-soft);
      color: var(--accent);
      border: 1px solid var(--accent-stroke);
    }

    .app-subtitle {
      font-size: 12.5px;
      color: var(--text-tertiary);
    }

    .status-strip {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .health-chip {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      border-radius: 999px;
      background: var(--mica-alt);
      border: 1px solid var(--stroke-control);
      font-size: 12px;
      color: var(--text-secondary);
    }

    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--success);
      box-shadow: 0 0 0 3px var(--success-soft);
    }

    .status-dot.down {
      background: var(--critical);
      box-shadow: 0 0 0 3px var(--critical-soft);
    }

    /* Fluent Card Surface */
    .surface {
      background: var(--layer-card);
      border: 1px solid var(--stroke-surface);
      border-radius: var(--radius-lg);
      padding: 18px;
      margin-bottom: 16px;
    }

    /* Search Bar */
    .search-form {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 10px;
      margin-bottom: 12px;
    }

    .fluent-input-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }

    .fluent-input-wrap svg {
      position: absolute;
      left: 12px;
      color: var(--text-tertiary);
      pointer-events: none;
    }

    .fluent-input {
      width: 100%;
      background: var(--layer-control);
      color: var(--text-primary);
      border: 1px solid var(--stroke-control);
      border-bottom: 1.5px solid var(--stroke-control-bottom);
      border-radius: var(--radius-sm);
      padding: 10px 12px 10px 38px;
      font-family: var(--font-ui);
      font-size: 14px;
      outline: none;
      transition: background 0.12s, border-color 0.12s;
    }

    .fluent-input:hover { background: var(--layer-control-hover); }
    .fluent-input:focus {
      background: var(--mica-alt);
      border-color: var(--stroke-control);
      border-bottom: 2px solid var(--accent);
    }

    .btn-accent {
      background: var(--accent);
      color: var(--accent-text);
      border: 1px solid transparent;
      border-radius: var(--radius-sm);
      padding: 0 20px;
      font-family: var(--font-ui);
      font-size: 13.5px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.12s, opacity 0.12s;
    }

    .btn-accent:hover { background: var(--accent-hover); }
    .btn-accent:disabled { opacity: 0.55; cursor: wait; }

    .btn-subtle {
      background: var(--layer-control);
      color: var(--text-primary);
      border: 1px solid var(--stroke-control);
      border-radius: var(--radius-sm);
      padding: 6px 11px;
      font-family: var(--font-ui);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: background 0.12s, border-color 0.12s;
    }

    .btn-subtle:hover { background: var(--layer-control-hover); }
    .btn-subtle.active {
      background: var(--accent-soft);
      border-color: var(--accent-stroke);
      color: var(--accent);
    }

    .quick-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }

    .meta-label {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--text-tertiary);
      text-transform: uppercase;
      letter-spacing: 0.04em;
      margin-right: 4px;
    }

    /* Controls Grid */
    .controls-grid {
      display: grid;
      grid-template-columns: 1.4fr 1fr;
      gap: 16px;
      padding-top: 14px;
      border-top: 1px solid var(--stroke-surface);
    }

    @media (max-width: 820px) {
      .controls-grid { grid-template-columns: 1fr; }
    }

    .control-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
    }

    .link-action {
      background: none;
      border: none;
      color: var(--accent);
      font-size: 12px;
      cursor: pointer;
      font-family: var(--font-ui);
    }

    .link-action:hover { text-decoration: underline; }

    /* Fluent Checkboxes */
    .cards-row {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }

    @media (max-width: 600px) {
      .cards-row { grid-template-columns: 1fr; }
    }

    .fluent-check {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 9px 11px;
      border-radius: var(--radius-md);
      background: var(--mica-alt);
      border: 1px solid var(--stroke-control);
      cursor: pointer;
      user-select: none;
      transition: background 0.12s, border-color 0.12s;
    }

    .fluent-check:hover { background: var(--layer-elevated); }
    .fluent-check.checked {
      background: var(--layer-elevated);
      border-color: var(--accent-stroke);
    }

    .fluent-check input[type="checkbox"] {
      width: 16px;
      height: 16px;
      accent-color: var(--accent);
      cursor: pointer;
      flex-shrink: 0;
    }

    .card-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }

    .card-meta-name { font-size: 13px; font-weight: 600; color: var(--text-primary); }
    .card-meta-sub { font-size: 11px; color: var(--text-tertiary); }

    /* Basket Input */
    .basket-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .basket-field {
      display: flex;
      align-items: center;
      width: 118px;
      background: var(--layer-control);
      border: 1px solid var(--stroke-control);
      border-bottom: 1.5px solid var(--stroke-control-bottom);
      border-radius: var(--radius-sm);
      padding: 0 10px;
    }

    .basket-field:focus-within {
      background: var(--mica-alt);
      border-bottom: 2px solid var(--accent);
    }

    .basket-field input {
      width: 100%;
      background: transparent;
      border: none;
      color: var(--text-primary);
      padding: 8px 2px;
      font-size: 13.5px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      outline: none;
    }

    .basket-field span {
      font-size: 12px;
      color: var(--text-tertiary);
      font-weight: 600;
    }

    /* InfoBar Alerts */
    .infobar {
      display: none;
      padding: 10px 14px;
      border-radius: var(--radius-md);
      margin-bottom: 14px;
      font-size: 13px;
      border: 1px solid;
    }

    .infobar.show { display: block; }
    .infobar.warn { background: var(--caution-soft); border-color: var(--caution-stroke); color: var(--caution); }
    .infobar.err { background: var(--critical-soft); border-color: rgba(255, 153, 164, 0.35); color: var(--critical); }

    /* KPI Row */
    .kpi-row {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      margin-bottom: 16px;
    }

    @media (max-width: 900px) { .kpi-row { grid-template-columns: repeat(2, 1fr); } }
    @media (max-width: 520px) { .kpi-row { grid-template-columns: 1fr; } }

    .kpi {
      background: var(--layer-card);
      border: 1px solid var(--stroke-surface);
      border-radius: var(--radius-lg);
      padding: 14px 16px;
    }

    .kpi-title {
      font-size: 11.5px;
      color: var(--text-tertiary);
      text-transform: uppercase;
      letter-spacing: 0.04em;
      margin-bottom: 4px;
    }

    .kpi-num {
      font-size: 22px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.02em;
    }

    .kpi-num.good { color: var(--success); }
    .kpi-num.accent { color: var(--accent); }

    .kpi-sub {
      margin-top: 4px;
      font-size: 12px;
      color: var(--text-secondary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Table Header & Toolbar */
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 12px;
    }

    .toolbar h2 {
      font-size: 15px;
      font-weight: 600;
    }

    .toolbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    select.fluent-select {
      background: var(--layer-control);
      color: var(--text-primary);
      border: 1px solid var(--stroke-control);
      border-radius: var(--radius-sm);
      padding: 6px 10px;
      font-family: var(--font-ui);
      font-size: 12.5px;
      outline: none;
      cursor: pointer;
    }

    select.fluent-select option {
      background: #272727;
      color: #ffffff;
    }

    /* Comparison Table */
    .table-container {
      overflow-x: auto;
      border: 1px solid var(--stroke-surface);
      border-radius: var(--radius-lg);
      background: var(--layer-card);
    }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }

    thead th {
      background: var(--mica-alt);
      color: var(--text-tertiary);
      font-size: 11.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 11px 14px;
      text-align: left;
      border-bottom: 1px solid var(--stroke-surface);
      white-space: nowrap;
    }

    tbody td {
      padding: 12px 14px;
      border-bottom: 1px solid var(--stroke-surface);
      vertical-align: middle;
    }

    tbody tr:last-child td { border-bottom: none; }
    tbody tr:hover td { background: rgba(255, 255, 255, 0.03); }
    tbody tr.top-pick td { background: rgba(108, 203, 95, 0.055); }

    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }

    .market-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 9px;
      border-radius: var(--radius-sm);
      font-size: 12px;
      font-weight: 600;
      background: var(--mica-alt);
      border: 1px solid var(--stroke-control);
      white-space: nowrap;
    }

    .product-name {
      font-weight: 600;
      color: var(--text-primary);
    }

    .product-name a {
      color: inherit;
      text-decoration: none;
    }

    .product-name a:hover { color: var(--accent); }

    .product-sub {
      font-size: 11.5px;
      color: var(--text-tertiary);
      margin-top: 2px;
    }

    .price-eff {
      font-size: 15px;
      font-weight: 700;
      color: var(--success);
    }

    .price-reg {
      color: var(--text-tertiary);
      text-decoration: line-through;
      font-size: 12.5px;
    }

    .price-reg.plain { text-decoration: none; color: var(--text-secondary); }

    .discount-tag {
      display: inline-block;
      margin-left: 6px;
      padding: 1px 6px;
      border-radius: var(--radius-sm);
      background: var(--success-soft);
      border: 1px solid var(--success-stroke);
      color: var(--success);
      font-size: 11px;
      font-weight: 700;
    }

    .unit-badge {
      display: inline-block;
      padding: 3px 8px;
      border-radius: var(--radius-sm);
      background: var(--mica-alt);
      border: 1px solid var(--stroke-control);
      color: var(--text-secondary);
      font-size: 12px;
      font-weight: 600;
    }

    .campaign-applied {
      display: inline-block;
      padding: 3px 8px;
      border-radius: var(--radius-sm);
      background: var(--accent-soft);
      border: 1px solid var(--accent-stroke);
      color: var(--accent);
      font-size: 11.5px;
      font-weight: 600;
    }

    .potential-box {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }

    .potential-price {
      color: var(--caution);
      font-weight: 700;
    }

    .unlock-mini {
      background: var(--caution-soft);
      color: var(--caution);
      border: 1px solid var(--caution-stroke);
      border-radius: var(--radius-sm);
      padding: 2px 7px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }

    .unlock-mini:hover { background: rgba(252, 225, 0, 0.22); }

    .cache-tag {
      display: inline-block;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
    }

    .cache-tag.hit { background: var(--success-soft); color: var(--success); border: 1px solid var(--success-stroke); }
    .cache-tag.miss { background: var(--accent-soft); color: var(--accent); border: 1px solid var(--accent-stroke); }

    /* Raw API Inspector */
    .dev-box {
      margin-top: 16px;
      background: var(--layer-card);
      border: 1px solid var(--stroke-surface);
      border-radius: var(--radius-lg);
      overflow: hidden;
    }

    .dev-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 10px 14px;
      background: var(--mica-alt);
    }

    .endpoint-code {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-secondary);
      word-break: break-all;
    }

    pre#rawJson {
      display: none;
      padding: 14px;
      margin: 0;
      max-height: 380px;
      overflow: auto;
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-secondary);
      background: #171717;
      border-top: 1px solid var(--stroke-surface);
    }

    pre#rawJson.open { display: block; }

    .empty {
      padding: 36px 20px;
      text-align: center;
      color: var(--text-tertiary);
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="titlebar">
      <div class="app-identity">
        <div class="app-glyph">SS</div>
        <div>
          <div class="app-title">StreamShop <span class="pill-version">API Gateway</span></div>
          <div class="app-subtitle">Zincir market fiyat, sadakat kartı, sepet fırsatı ve birim fiyat (100g / 1L) karşılaştırma arayüzü</div>
        </div>
      </div>
      <div class="status-strip">
        <div class="health-chip">
          <span class="status-dot" id="healthDot"></span>
          <span id="healthText">Bağlanılıyor...</span>
        </div>
      </div>
    </header>

    <section class="surface">
      <form id="searchForm" class="search-form">
        <div class="fluent-input-wrap">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input id="queryInput" class="fluent-input" type="text" value="" placeholder="Ürün veya marka ara (örn. süt, çay, kahve, yumurta, zeytinyağı, makarna)..." autocomplete="off" autofocus />
        </div>
        <button id="searchBtn" class="btn-accent" type="submit">Fiyatları Karşılaştır</button>
      </form>

      <div class="quick-row">
        <span class="meta-label">Örnek Aramalar:</span>
        <button type="button" class="btn-subtle quick-q" data-q="süt">Süt</button>
        <button type="button" class="btn-subtle quick-q" data-q="çay">Çay</button>
        <button type="button" class="btn-subtle quick-q" data-q="kahve">Türk Kahvesi</button>
        <button type="button" class="btn-subtle quick-q" data-q="yumurta">Yumurta</button>
        <button type="button" class="btn-subtle quick-q" data-q="zeytinyağı">Zeytinyağı</button>
        <button type="button" class="btn-subtle quick-q" data-q="makarna">Makarna</button>
      </div>

      <div class="controls-grid">
        <div>
          <div class="control-header">
            <span class="meta-label">Sadakat Kartlarım</span>
            <button type="button" class="link-action" id="toggleAllBtn">Tümünü Seç / Kaldır</button>
          </div>
          <div class="cards-row" id="cardsRow">
            <label class="fluent-check checked">
              <input type="checkbox" value="migros_money" checked />
              <span class="card-dot" style="background: var(--migros);"></span>
              <div>
                <div class="card-meta-name">Migros Money</div>
                <div class="card-meta-sub">Money / Gold</div>
              </div>
            </label>
            <label class="fluent-check checked">
              <input type="checkbox" value="carrefoursa_kart" checked />
              <span class="card-dot" style="background: var(--carrefour);"></span>
              <div>
                <div class="card-meta-name">CarrefourSA Kart</div>
                <div class="card-meta-sub">Kart / Üni Kart</div>
              </div>
            </label>
            <label class="fluent-check">
              <input type="checkbox" value="a101_plus" />
              <span class="card-dot" style="background: var(--a101);"></span>
              <div>
                <div class="card-meta-name">A101 Plus</div>
                <div class="card-meta-sub">Plus / Bakiye</div>
              </div>
            </label>
          </div>
        </div>

        <div>
          <div class="control-header">
            <span class="meta-label">Sepet Tutarı (TL)</span>
            <span style="font-size: 11.5px; color: var(--text-tertiary);">25 TL+ kasada fırsatları açar</span>
          </div>
          <div class="basket-row">
            <div class="basket-field">
              <input id="basketInput" type="number" min="0" step="5" value="50" />
              <span>TL</span>
            </div>
            <button type="button" class="btn-subtle basket-preset" data-b="0">0 TL</button>
            <button type="button" class="btn-subtle basket-preset" data-b="25">25 TL</button>
            <button type="button" class="btn-subtle basket-preset active" data-b="50">50 TL</button>
            <button type="button" class="btn-subtle basket-preset" data-b="100">100 TL</button>
          </div>
        </div>
      </div>
    </section>

    <div id="errBar" class="infobar err"></div>
    <div id="warnBar" class="infobar warn"></div>

    <section class="kpi-row">
      <div class="kpi">
        <div class="kpi-title">En Ucuz Efektif Fiyat</div>
        <div class="kpi-num good" id="kpiBest">—</div>
        <div class="kpi-sub" id="kpiBestSub">Sorgu bekleniyor</div>
      </div>
      <div class="kpi">
        <div class="kpi-title">En İyi Birim Fiyat</div>
        <div class="kpi-num accent" id="kpiUnit">—</div>
        <div class="kpi-sub" id="kpiUnitSub">100g / 1L / adet</div>
      </div>
      <div class="kpi">
        <div class="kpi-title">Potansiyel En İyi Fiyat</div>
        <div class="kpi-num" id="kpiPot">—</div>
        <div class="kpi-sub" id="kpiPotSub">Kart / sepet koşuluyla</div>
      </div>
      <div class="kpi">
        <div class="kpi-title">Önbellek &amp; Gecikme</div>
        <div class="kpi-num" id="kpiTime">—</div>
        <div class="kpi-sub" id="kpiCache">moka 15 dk TTL</div>
      </div>
    </section>

    <section>
      <div class="toolbar">
        <h2 id="tableTitle">Canlı Fiyat &amp; Birim Fiyat Karşılaştırma Tablosu</h2>
        <div class="toolbar-actions">
          <select id="sortSelect" class="fluent-select">
            <option value="effective">Sırala: Efektif Fiyat (Ucuzdan Pahalıya)</option>
            <option value="unit">Sırala: Birim Fiyat (100g / 1L)</option>
            <option value="potential">Sırala: Potansiyel En İyi Fiyat</option>
          </select>
        </div>
      </div>

      <div class="table-container" id="tableWrap">
        <div class="empty">Aramak istediğin ürün veya markayı yukarı yazıp <strong>Fiyatları Karşılaştır</strong>'a tıkla.<br/>Migros ve Market Fiyatı üzerinden güncel canlı market fiyatları anında getirilecektir.</div>
      </div>
    </section>

    <section class="dev-box">
      <div class="dev-bar">
        <div class="endpoint-code" id="endpointCode">GET /api/v1/search?q=...</div>
        <div style="display:flex; gap:8px;">
          <button type="button" class="btn-subtle" id="copyCurlBtn">curl Kopyala</button>
          <button type="button" class="btn-subtle" id="toggleJsonBtn">Ham JSON</button>
        </div>
      </div>
      <pre id="rawJson"></pre>
    </section>
  </div>

  <script>
    const appState = { data: null, sort: "effective", lastUrl: "", lastMs: 0 };

    const $ = id => document.getElementById(id);

    function fmtTL(v) {
      return new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) + " TL";
    }

    function esc(s) {
      return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function marketDotColor(market) {
      const m = (market || "").toLowerCase();
      if (m.includes("migros")) return "var(--migros)";
      if (m.includes("carrefour")) return "var(--carrefour)";
      if (m.includes("şok") || m.includes("sok")) return "var(--sok)";
      if (m.includes("a101")) return "var(--a101)";
      if (m.includes("bim") || m.includes("bİm") || m.includes("bım")) return "var(--bim)";
      if (m.includes("tarım") || m.includes("tarim")) return "var(--tarim)";
      return "var(--mf)";
    }

    function cardText(c) {
      if (c === "migros_money") return "Migros Money";
      if (c === "carrefoursa_kart") return "CarrefourSA Kart";
      if (c === "a101_plus") return "A101 Plus";
      if (c && typeof c === "object" && c.other) return c.other;
      return String(c || "");
    }

    function campaignLabel(c) {
      if (!c) return null;
      const d = c.details || {};
      switch (c.type) {
        case "direct_discount": return `İndirimli ${fmtTL(d.promo_price)}`;
        case "loyalty_price": return `${cardText(d.card)} ile ${fmtTL(d.promo_price)}`;
        case "min_basket": {
          const p = d.required_card ? `${cardText(d.required_card)} + ` : "";
          return `${p}${fmtTL(d.threshold)} Sepet -> ${fmtTL(d.promo_price)}`;
        }
        case "multi_buy": {
          const p = d.required_card ? `${cardText(d.required_card)} • ` : "";
          return `${p}${d.buy} Al ${d.pay} Öde`;
        }
        case "second_item_discount": {
          const p = d.required_card ? `${cardText(d.required_card)} • ` : "";
          return `${p}2. Ürüne %${d.percent} İndirim`;
        }
        case "points_back": return `${cardText(d.card)} ile ${fmtTL(d.amount_tl)} Puan`;
        default: return typeof d === "string" ? d : "Kampanya";
      }
    }

    function selectedCards() {
      return Array.from($("cardsRow").querySelectorAll("input:checked")).map(i => i.value);
    }

    function syncCardStyles() {
      $("cardsRow").querySelectorAll(".fluent-check").forEach(lbl => {
        lbl.classList.toggle("checked", lbl.querySelector("input").checked);
      });
    }

    async function fetchHealth() {
      try {
        const res = await fetch("/api/v1/health");
        if (!res.ok) throw new Error();
        const h = await res.json();
        $("healthDot").classList.remove("down");
        const modeText = h.mode === "live" ? "Canlı Fiyatlar" : "Mock Mod";
        $("healthText").textContent = `${modeText} (${h.markets.join(" + ")}) • ${h.cache_ttl_minutes} dk Cache • ${h.adapter_timeout_secs}s Timeout`;
      } catch {
        $("healthDot").classList.add("down");
        $("healthText").textContent = "Sunucu çevrimdışı";
      }
    }

    async function runSearch() {
      const q = $("queryInput").value.trim();
      const basket = Math.max(0, Number($("basketInput").value) || 0);
      const cards = selectedCards();

      $("errBar").classList.remove("show");
      $("warnBar").classList.remove("show");

      if (!q) {
        $("errBar").textContent = "Arama sorgusu boş olamaz.";
        $("errBar").classList.add("show");
        return;
      }

      const params = new URLSearchParams({ q, basket: String(basket) });
      if (cards.length) params.set("cards", cards.join(","));

      const url = `/api/v1/search?${params.toString()}`;
      appState.lastUrl = url;
      $("endpointCode").textContent = `GET ${url}`;
      $("searchBtn").disabled = true;

      const t0 = performance.now();
      try {
        const res = await fetch(url);
        const ms = Math.round(performance.now() - t0);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        appState.data = json;
        appState.lastMs = ms;
        render(json, ms);
      } catch (err) {
        $("errBar").textContent = `İstek başarısız: ${err.message}`;
        $("errBar").classList.add("show");
      } finally {
        $("searchBtn").disabled = false;
      }
    }

    function render(data, ms) {
      $("rawJson").textContent = JSON.stringify(data, null, 2);

      if (data.failed_markets && data.failed_markets.length) {
        $("warnBar").textContent = "Hata / zaman aşımı veren marketler: " +
          data.failed_markets.map(f => `${f.market} (${f.reason})`).join(" • ");
        $("warnBar").classList.add("show");
      }

      const results = data.results || [];
      $("kpiTime").textContent = `${ms} ms`;
      $("kpiCache").innerHTML = data.cache_hit
        ? `<span class="cache-tag hit">CACHE HIT</span> ${results.length} sonuç dinamik hesaplandı`
        : `<span class="cache-tag miss">CACHE MISS</span> ${results.length} sonuç önbelleğe alındı`;

      if (!results.length) {
        $("kpiBest").textContent = "—";
        $("kpiBestSub").textContent = "Eşleşen ürün yok";
        $("kpiUnit").textContent = "—";
        $("kpiUnitSub").textContent = "—";
        $("kpiPot").textContent = "—";
        $("kpiPotSub").textContent = "—";
        $("tableTitle").textContent = `"${data.query}" için 0 sonuç`;
        $("tableWrap").innerHTML = `<div class="empty"><strong>${esc(data.query)}</strong> için sonuç bulunamadı. Üstteki hızlı test butonlarını deneyebilirsin.</div>`;
        return;
      }

      const cheapest = results[0];
      const save = cheapest.price_breakdown.regular_price - cheapest.price_breakdown.effective_price;
      $("kpiBest").textContent = fmtTL(cheapest.price_breakdown.effective_price);
      $("kpiBestSub").textContent = save > 0.005
        ? `${cheapest.market} • ${fmtTL(save)} tasarruf`
        : `${cheapest.market} • ${cheapest.name}`;

      const withUnit = results.filter(r => r.unit_price);
      if (withUnit.length) {
        const bestU = withUnit.reduce((a, b) => a.unit_price.price_per_reference <= b.unit_price.price_per_reference ? a : b);
        $("kpiUnit").textContent = `${fmtTL(bestU.unit_price.price_per_reference)} / ${bestU.unit_price.reference_unit}`;
        $("kpiUnitSub").textContent = `${bestU.market} • ${bestU.name}`;
      } else {
        $("kpiUnit").textContent = "—";
        $("kpiUnitSub").textContent = "Birim bilgisi yok";
      }

      const bestP = results.reduce((a, b) => a.price_breakdown.potential_best_price <= b.price_breakdown.potential_best_price ? a : b);
      $("kpiPot").textContent = fmtTL(bestP.price_breakdown.potential_best_price);
      const diff = cheapest.price_breakdown.effective_price - bestP.price_breakdown.potential_best_price;
      $("kpiPotSub").textContent = diff > 0.005
        ? `${bestP.market} ile ${fmtTL(diff)} ek indirim mümkün`
        : "Aktif kart & sepetle en iyi fiyattasın";

      const sorted = [...results];
      if (appState.sort === "unit") {
        sorted.sort((a, b) => (a.unit_price?.price_per_reference ?? 1e9) - (b.unit_price?.price_per_reference ?? 1e9));
      } else if (appState.sort === "potential") {
        sorted.sort((a, b) => a.price_breakdown.potential_best_price - b.price_breakdown.potential_best_price);
      }

      $("tableTitle").textContent = `"${data.query}" — ${sorted.length} Ürün Karşılaştırması`;
      $("tableWrap").innerHTML = `
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Market</th>
              <th>Ürün</th>
              <th class="num">Liste Fiyatı</th>
              <th class="num">Efektif Fiyat</th>
              <th class="num">Birim Fiyat</th>
              <th>Uygulanan Kampanya</th>
              <th class="num">Potansiyel En İyi</th>
            </tr>
          </thead>
          <tbody>
            ${sorted.map((item, i) => {
              const pb = item.price_breakdown;
              const disc = pb.effective_price < pb.regular_price;
              const pct = disc ? Math.round(((pb.regular_price - pb.effective_price) / pb.regular_price) * 100) : 0;
              const unitHtml = item.unit_price
                ? `<span class="unit-badge">${fmtTL(item.unit_price.price_per_reference)} / ${esc(item.unit_price.reference_unit)}</span>`
                : `<span style="color:var(--text-tertiary);">—</span>`;
              const applied = campaignLabel(pb.applied_campaign);
              const nameHtml = item.url
                ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.name)} &#8599;</a>`
                : esc(item.name);

              let potHtml = `<span style="color:var(--text-tertiary);">${fmtTL(pb.potential_best_price)}</span>`;
              if (pb.potential_best_price < pb.effective_price && pb.potential_campaign) {
                const pc = pb.potential_campaign;
                const d = pc.details || {};
                const reqCard = d.card || d.required_card || "";
                const reqBasket = pc.type === "min_basket" ? d.threshold : "";
                let btn = "";
                if (reqCard && ["migros_money", "carrefoursa_kart", "a101_plus"].includes(reqCard) && !selectedCards().includes(reqCard)) {
                  btn = `<button type="button" class="unlock-mini" data-card="${reqCard}" data-basket="${reqBasket}">+ ${esc(cardText(reqCard))}</button>`;
                } else if (reqBasket && Number($("basketInput").value) < Number(reqBasket)) {
                  btn = `<button type="button" class="unlock-mini" data-basket="${reqBasket}">Sepet ${reqBasket} TL</button>`;
                }
                potHtml = `<div class="potential-box"><span class="potential-price" title="${esc(campaignLabel(pc))}">${fmtTL(pb.potential_best_price)}</span>${btn}</div>`;
              }

              const subParts = [];
              if (item.updated_at) subParts.push(item.updated_at);
              if (item.branch) subParts.push(item.branch);
              if (item.raw_campaign_texts && item.raw_campaign_texts.length) subParts.push(item.raw_campaign_texts.join(" • "));

              return `
                <tr class="${i === 0 ? "top-pick" : ""}">
                  <td style="color:var(--text-tertiary); font-weight:600;">${i + 1}</td>
                  <td><span class="market-pill"><span class="card-dot" style="background:${marketDotColor(item.market)};"></span>${esc(item.market)}</span></td>
                  <td>
                    <div class="product-name">${nameHtml}</div>
                    ${subParts.length ? `<div class="product-sub">${esc(subParts.join(" · "))}</div>` : ""}
                  </td>
                  <td class="num"><span class="price-reg ${disc ? "" : "plain"}">${fmtTL(pb.regular_price)}</span></td>
                  <td class="num"><span class="price-eff">${fmtTL(pb.effective_price)}</span>${pct > 0 ? `<span class="discount-tag">-%${pct}</span>` : ""}</td>
                  <td class="num">${unitHtml}</td>
                  <td>${applied ? `<span class="campaign-applied">${esc(applied)}</span>` : `<span style="color:var(--text-tertiary);">—</span>`}</td>
                  <td class="num">${potHtml}</td>
                </tr>`;
            }).join("")}
          </tbody>
        </table>`;
    }

    $("searchForm").addEventListener("submit", e => {
      e.preventDefault();
      document.querySelectorAll(".quick-q").forEach(b => b.classList.toggle("active", b.dataset.q === $("queryInput").value.trim().toLowerCase()));
      runSearch();
    });

    document.querySelectorAll(".quick-q").forEach(btn => {
      btn.addEventListener("click", () => {
        $("queryInput").value = btn.dataset.q;
        document.querySelectorAll(".quick-q").forEach(b => b.classList.toggle("active", b === btn));
        runSearch();
      });
    });

    $("cardsRow").addEventListener("change", () => {
      syncCardStyles();
      if ($("queryInput").value.trim()) runSearch();
    });

    $("toggleAllBtn").addEventListener("click", () => {
      const boxes = Array.from($("cardsRow").querySelectorAll("input"));
      const all = boxes.every(b => b.checked);
      boxes.forEach(b => { b.checked = !all; });
      syncCardStyles();
      if ($("queryInput").value.trim()) runSearch();
    });

    document.querySelectorAll(".basket-preset").forEach(btn => {
      btn.addEventListener("click", () => {
        $("basketInput").value = btn.dataset.b;
        document.querySelectorAll(".basket-preset").forEach(b => b.classList.toggle("active", b === btn));
        if ($("queryInput").value.trim()) runSearch();
      });
    });

    let timer = null;
    $("basketInput").addEventListener("input", () => {
      document.querySelectorAll(".basket-preset").forEach(b => b.classList.toggle("active", Number(b.dataset.b) === Number($("basketInput").value)));
      clearTimeout(timer);
      if ($("queryInput").value.trim()) timer = setTimeout(runSearch, 220);
    });

    $("sortSelect").addEventListener("change", () => {
      appState.sort = $("sortSelect").value;
      if (appState.data) render(appState.data, appState.lastMs);
    });

    $("tableWrap").addEventListener("click", e => {
      const btn = e.target.closest(".unlock-mini");
      if (!btn) return;
      if (btn.dataset.card) {
        const cb = $("cardsRow").querySelector(`input[value="${btn.dataset.card}"]`);
        if (cb) cb.checked = true;
        syncCardStyles();
      }
      if (btn.dataset.basket && Number($("basketInput").value) < Number(btn.dataset.basket)) {
        $("basketInput").value = btn.dataset.basket;
        document.querySelectorAll(".basket-preset").forEach(b => b.classList.toggle("active", Number(b.dataset.b) === Number(btn.dataset.basket)));
      }
      runSearch();
    });

    $("toggleJsonBtn").addEventListener("click", () => {
      const open = $("rawJson").classList.toggle("open");
      $("toggleJsonBtn").classList.toggle("active", open);
    });

    $("copyCurlBtn").addEventListener("click", async () => {
      if (!appState.lastUrl) return;
      const cmd = `curl.exe -s "${window.location.origin}${appState.lastUrl}"`;
      try {
        await navigator.clipboard.writeText(cmd);
        $("copyCurlBtn").textContent = "Kopyalandı!";
        setTimeout(() => { $("copyCurlBtn").textContent = "curl Kopyala"; }, 1200);
      } catch {
        $("copyCurlBtn").textContent = "Kopyalanamadı";
      }
    });

    syncCardStyles();
    fetchHealth();
  </script>
</body>
</html>
"##;

/// Serves the embedded dark Windows 11 Fluent test UI at `GET /`.
pub async fn index() -> Html<&'static str> {
    Html(FLUENT_UI_HTML)
}
