(() => {
  "use strict";

  const invoke = (...args) => window.__TAURI__.core.invoke(...args);

  const state = {
    view: "dashboard",
    snapshot: null,
    runningApps: [],
    appsFilter: "network",
    appsSearch: "",
    iconCache: new Map(),
    bwHistory: [], // { down: number, up: number }
    maxBwPoints: 45,
    vpnDismissed: false,
    detectedVpnApps: [],
    modalAccent: "#6366f1",
    busyMaster: false,
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normPath(p) {
    return String(p || "").trim().toLowerCase();
  }

  function formatSpeed(bytesPerSec) {
    const bitsPerSec = (bytesPerSec || 0) * 8;
    if (bitsPerSec >= 1_000_000_000) {
      return `${(bitsPerSec / 1_000_000_000).toFixed(2)} Gbps`;
    }
    if (bitsPerSec >= 1_000_000) {
      return `${(bitsPerSec / 1_000_000).toFixed(2)} Mbps`;
    }
    if (bitsPerSec >= 1_000) {
      return `${(bitsPerSec / 1_000).toFixed(0)} Kbps`;
    }
    return `${bitsPerSec.toFixed(0)} bps`;
  }

  function formatDuration(isoSince) {
    if (!isoSince) return "00:00:00";
    const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(isoSince)) / 1000));
    const h = String(Math.floor(diffSec / 3600)).padStart(2, "0");
    const m = String(Math.floor((diffSec % 3600) / 60)).padStart(2, "0");
    const s = String(diffSec % 60).padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

  function formatTime(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString("tr-TR", { hour12: false });
    } catch {
      return "-";
    }
  }

  function toast(message, type = "info") {
    const container = $("toast-container");
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(8px)";
      el.style.transition = "all 0.2s ease";
      setTimeout(() => el.remove(), 220);
    }, 3400);
  }

  function getActiveProfile() {
    const cfg = state.snapshot?.config;
    if (!cfg || !cfg.profiles?.length) return null;
    return cfg.profiles.find((p) => p.id === cfg.active_profile_id) || cfg.profiles[0];
  }

  function getWhitelistedSet() {
    const prof = getActiveProfile();
    const set = new Set();
    if (prof) {
      for (const e of prof.entries) {
        set.add(normPath(e.path));
      }
    }
    return set;
  }

  function getEnabledWhitelistedSet() {
    const prof = getActiveProfile();
    const set = new Set();
    if (prof) {
      for (const e of prof.entries) {
        if (e.enabled) set.add(normPath(e.path));
      }
    }
    return set;
  }

  // Navigation
  function switchView(viewName) {
    state.view = viewName;
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    document.querySelectorAll(".view").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `view-${viewName}`);
    });
    if (viewName === "apps") {
      refreshRunningApps(true);
    }
  }

  // Data Refresh
  async function refreshDashboard() {
    try {
      const snap = await invoke("get_dashboard_snapshot");
      state.snapshot = snap;

      if (snap.bandwidth) {
        state.bwHistory.push({
          down: snap.bandwidth.download_bps || 0,
          up: snap.bandwidth.upload_bps || 0,
        });
        if (state.bwHistory.length > state.maxBwPoints) {
          state.bwHistory.shift();
        }
      }

      renderAll();
      prefetchWhitelistIcons();
    } catch (err) {
      console.error("Dashboard yenileme hatası:", err);
    }
  }

  async function refreshRunningApps(includeIcons = true) {
    try {
      const apps = await invoke("list_running_apps", { includeIcons });
      state.runningApps = apps || [];
      for (const app of state.runningApps) {
        if (app.icon_data_url) {
          state.iconCache.set(normPath(app.path), app.icon_data_url);
        }
      }
      state.detectedVpnApps = state.runningApps.filter((a) => a.is_vpn_helper);
      $("nav-apps-count").textContent = String(
        state.runningApps.filter((a) => a.tcp_connections + a.udp_endpoints > 0).length
      );
      renderVpnBanner();
      renderRunningApps();
      renderWhitelist();
    } catch (err) {
      console.error("Uygulama tarama hatası:", err);
    }
  }

  async function prefetchWhitelistIcons() {
    const prof = getActiveProfile();
    if (!prof) return;
    let updated = false;
    for (const entry of prof.entries) {
      const key = normPath(entry.path);
      if (!state.iconCache.has(key)) {
        state.iconCache.set(key, null);
        try {
          const url = await invoke("get_exe_icon", { path: entry.path });
          state.iconCache.set(key, url || null);
          if (url) updated = true;
        } catch {
          // ignore
        }
      }
    }
    if (updated) {
      renderWhitelist();
    }
  }

  // Renderers
  function renderAll() {
    const snap = state.snapshot;
    if (!snap) return;

    const { service_info, status, config, bandwidth, blocked_feed } = snap;

    // Sidebar service pill
    const pill = $("service-pill");
    const online = Boolean(service_info?.pipe_connected);
    pill.classList.toggle("online", online);
    pill.classList.toggle("offline", !online);
    $("service-pill-title").textContent = online ? "Arka Plan Servisi Aktif" : "Servis Bağlı Değil";
    $("service-pill-sub").textContent = online
      ? status.service_mode
      : "Önizleme — Başlatmak için tıkla";

    $("service-offline-banner").classList.toggle("hidden", online);

    // Sidebar stats & emergency button
    $("sidebar-allowed-count").textContent = String(status.allowed_app_count);
    $("sidebar-filter-count").textContent = String(status.active_filter_count);
    $("btn-emergency-unlock").classList.toggle("hidden", !status.lockdown_active);

    // Blocked nav badge
    const navBlocked = $("nav-blocked-count");
    const totalBlocked = blocked_feed?.total_blocked || 0;
    navBlocked.textContent = totalBlocked > 999 ? "999+" : String(totalBlocked);
    navBlocked.classList.toggle("hidden", totalBlocked === 0);

    // Hero card
    const hero = $("hero-card");
    const active = Boolean(status.lockdown_active);
    hero.classList.toggle("lockdown", active);

    const badge = $("hero-badge");
    badge.textContent = active ? "İZOLASYON AKTİF" : "NORMAL MOD";
    badge.className = `status-badge ${active ? "active" : "idle"}`;

    const timer = $("hero-timer");
    timer.classList.toggle("hidden", !active);
    if (active) {
      timer.textContent = formatDuration(status.lockdown_since);
    }

    $("hero-title").textContent = active
      ? `Yalnızca ${status.allowed_app_count} İzinli Uygulama Aktif`
      : "Tüm Uygulamalar Serbest";

    $("hero-subtitle").textContent = active
      ? `Aktif profil "${status.active_profile_name}" çalışıyor. Liste dışındaki tüm uygulamaların gelen/giden ağ trafiği WFP ile çekirdek düzeyinde kesildi.`
      : "İzolasyonu başlattığında yalnızca aşağıdaki izinli listedeki uygulamalar ağa çıkabilir; arka plandaki tüm programlar anında kesilir.";

    const masterBtn = $("btn-master-toggle");
    masterBtn.classList.toggle("active", active);
    masterBtn.disabled = state.busyMaster;
    $("btn-master-label").textContent = state.busyMaster
      ? "Uygulanıyor..."
      : active
      ? "İzolasyonu Durdur"
      : "İzolasyonu Başlat";

    $("hero-allowed-count").textContent = String(status.allowed_app_count);
    $("hero-blocked-count").textContent = String(totalBlocked);
    $("hero-killed-count").textContent = String(status.last_killed_tcp_count || 0);

    // Bandwidth
    $("bw-iface").textContent = bandwidth?.active_interface || "-";
    $("bw-down-val").textContent = formatSpeed(bandwidth?.download_bps || 0);
    $("bw-up-val").textContent = formatSpeed(bandwidth?.upload_bps || 0);
    drawBandwidthChart();

    renderVpnBanner();
    renderProfiles();
    renderWhitelist();
    renderBlockedFeed();
    renderSettings(service_info, status, config.system_protection);
  }

  function renderVpnBanner() {
    const banner = $("vpn-helper-banner");
    if (state.vpnDismissed || !state.detectedVpnApps.length) {
      banner.classList.add("hidden");
      return;
    }
    const allowed = getEnabledWhitelistedSet();
    const unallowedVpn = state.detectedVpnApps.filter((a) => !allowed.has(normPath(a.path)));
    if (!unallowedVpn.length) {
      banner.classList.add("hidden");
      return;
    }
    const names = unallowedVpn.map((a) => a.exe_name).join(", ");
    $("vpn-banner-title").textContent = `VPN / Tünel Algılandı: ${names}`;
    $("vpn-banner-desc").textContent =
      "Aktif bir VPN/WARP tüneli kullanıyorsan bağlantının kesilmemesi için bu servise de izin vermelisin.";
    banner.classList.remove("hidden");
  }

  function renderProfiles() {
    const cfg = state.snapshot?.config;
    if (!cfg) return;
    const container = $("profiles-bar");
    const html = cfg.profiles
      .map((prof) => {
        const isActive = prof.id === cfg.active_profile_id;
        const enabledCount = prof.entries.filter((e) => e.enabled).length;
        const delBtn =
          cfg.profiles.length > 1
            ? `<button class="profile-del" data-del-profile="${escapeHtml(prof.id)}" title="Profili sil">&times;</button>`
            : "";
        return `
          <div class="profile-chip ${isActive ? "active" : ""}" style="--prof-color:${escapeHtml(prof.accent || "#6366f1")}" data-profile-id="${escapeHtml(prof.id)}">
            <span class="profile-dot"></span>
            <div class="profile-info">
              <strong>${escapeHtml(prof.name)}</strong>
              <span>${enabledCount} aktif / ${prof.entries.length} uygulama</span>
            </div>
            ${delBtn}
          </div>
        `;
      })
      .join("");
    if (container.dataset.lastHtml !== html) {
      container.innerHTML = html;
      container.dataset.lastHtml = html;
    }
  }

  function renderWhitelist() {
    const prof = getActiveProfile();
    const container = $("whitelist-list");
    if (!prof) {
      container.innerHTML = "";
      return;
    }

    $("whitelist-profile-tag").textContent = prof.name;

    if (!prof.entries.length) {
      const emptyHtml = `
        <div class="empty-state">
          <strong>Henüz izinli uygulama eklemedin</strong>
          <span>Yayın programını (örn. OBS Studio) veya oyununu ekle. İzolasyon açıldığında sadece eklediklerin internete çıkabilir.</span>
          <div style="display:flex; gap:8px; margin-top:8px;">
            <button class="btn btn-secondary btn-sm" data-empty-action="apps">Çalışanlardan Seç</button>
            <button class="btn btn-primary btn-sm" data-empty-action="browse">.exe Dosyası Seç</button>
          </div>
        </div>
      `;
      if (container.dataset.lastHtml !== emptyHtml) {
        container.innerHTML = emptyHtml;
        container.dataset.lastHtml = emptyHtml;
      }
      return;
    }

    const runningMap = new Map();
    for (const a of state.runningApps) {
      runningMap.set(normPath(a.path), a);
    }

    const html = prof.entries
      .map((entry) => {
        const key = normPath(entry.path);
        const running = runningMap.get(key);
        const iconUrl = state.iconCache.get(key);
        const exeName = entry.path.split("\\").pop() || entry.path;
        const initials = (entry.display_name || exeName).slice(0, 2).toUpperCase();

        const runTag = running
          ? `<span class="tag running">Çalışıyor${
              running.tcp_connections + running.udp_endpoints > 0
                ? ` • ${running.tcp_connections} TCP / ${running.udp_endpoints} UDP`
                : ""
            }</span>`
          : `<span class="tag idle">Kapalı</span>`;

        return `
          <div class="app-row ${entry.enabled ? "" : "disabled"}">
            <div class="app-icon">
              ${iconUrl ? `<img src="${iconUrl}" alt="" />` : escapeHtml(initials)}
            </div>
            <div class="app-meta">
              <div class="app-title-line">
                <strong>${escapeHtml(entry.display_name || exeName)}</strong>
                <span class="app-exe-pill">${escapeHtml(exeName)}</span>
                ${runTag}
              </div>
              <div class="app-path" title="${escapeHtml(entry.path)}">${escapeHtml(entry.path)}</div>
            </div>
            <div class="row-actions">
              <button class="btn btn-ghost btn-xs" data-add-folder="${escapeHtml(entry.path)}" title="Aynı klasördeki yardımcı .exe dosyalarını da ekle (örn. OBS browser source / oyun yardımcıları)">+ Klasör</button>
              <input type="checkbox" class="switch" data-toggle-path="${escapeHtml(entry.path)}" ${entry.enabled ? "checked" : ""} title="Bu uygulamayı aktif/pasif yap" />
              <button class="btn btn-danger-outline btn-xs" data-remove-path="${escapeHtml(entry.path)}">Kaldır</button>
            </div>
          </div>
        `;
      })
      .join("");

    if (container.dataset.lastHtml !== html) {
      container.innerHTML = html;
      container.dataset.lastHtml = html;
    }
  }

  function renderRunningApps() {
    const container = $("running-apps-list");
    const whitelisted = getWhitelistedSet();
    const q = state.appsSearch.trim().toLowerCase();

    const filtered = state.runningApps.filter((app) => {
      if (state.appsFilter === "network" && app.tcp_connections + app.udp_endpoints === 0) {
        return false;
      }
      if (state.appsFilter === "user" && app.is_system) {
        return false;
      }
      if (q) {
        const hay = `${app.display_name} ${app.exe_name} ${app.path}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      container.innerHTML = `
        <div class="empty-state">
          <strong>Eşleşen çalışan uygulama bulunamadı</strong>
          <span>Filtreyi "Kullanıcı Uygulamaları" veya "Tümü" olarak değiştirmeyi dene.</span>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered
      .map((app) => {
        const isAdded = whitelisted.has(normPath(app.path));
        const initials = (app.display_name || app.exe_name).slice(0, 2).toUpperCase();
        const netBadge =
          app.tcp_connections + app.udp_endpoints > 0
            ? `<span class="tag net">${app.tcp_connections} TCP • ${app.udp_endpoints} UDP</span>`
            : `<span class="tag idle">Ağ Yok</span>`;
        const sysBadge = app.is_system ? `<span class="tag system">Sistem</span>` : "";
        const vpnBadge = app.is_vpn_helper ? `<span class="tag vpn">VPN / Tünel</span>` : "";

        return `
          <div class="app-row">
            <div class="app-icon">
              ${app.icon_data_url ? `<img src="${app.icon_data_url}" alt="" />` : escapeHtml(initials)}
            </div>
            <div class="app-meta">
              <div class="app-title-line">
                <strong>${escapeHtml(app.display_name)}</strong>
                <span class="app-exe-pill">${escapeHtml(app.exe_name)}</span>
                ${netBadge}
                ${vpnBadge}
                ${sysBadge}
              </div>
              <div class="app-path" title="${escapeHtml(app.path)}">${escapeHtml(app.path)}</div>
            </div>
            <div class="row-actions">
              ${
                isAdded
                  ? `<button class="btn btn-success-soft btn-xs" data-remove-path="${escapeHtml(app.path)}">İzinli ✓ (Çıkar)</button>`
                  : `<button class="btn btn-primary btn-xs" data-add-path="${escapeHtml(app.path)}" data-add-name="${escapeHtml(app.display_name)}">+ İzin Ver</button>`
              }
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderBlockedFeed() {
    const feed = state.snapshot?.blocked_feed;
    const summaryEl = $("blocked-summary-list");
    const tbody = $("blocked-events-tbody");
    const whitelisted = getEnabledWhitelistedSet();

    if (!feed || (!feed.summaries.length && !feed.events.length)) {
      $("blocked-total-label").textContent = "Toplam: 0";
      summaryEl.innerHTML = `<div class="muted" style="grid-column:1/-1; padding:12px 4px;">Henüz engellenen bağlantı kaydı yok. İzolasyonu başlattığında engellenen denemeler anlık olarak burada görünür.</div>`;
      tbody.innerHTML = `<tr><td colspan="6" class="muted" style="text-align:center; padding:24px;">Kayıt yok</td></tr>`;
      return;
    }

    $("blocked-total-label").textContent = `Toplam: ${feed.total_blocked} engellenen deneme`;

    summaryEl.innerHTML = feed.summaries
      .slice(0, 18)
      .map((item) => {
        const canAllow = item.app_path.toLowerCase().endsWith(".exe");
        const isAllowedNow = whitelisted.has(normPath(item.app_path));
        return `
          <div class="blocked-summary-card">
            <div class="blocked-summary-info">
              <strong title="${escapeHtml(item.app_path)}">${escapeHtml(item.exe_name)}</strong>
              <span title="${escapeHtml(item.last_remote)}">Son: ${escapeHtml(item.last_remote)}</span>
            </div>
            <div style="display:flex; align-items:center; gap:7px; flex-shrink:0;">
              <span class="blocked-count-pill">${item.count}x</span>
              ${
                canAllow && !isAllowedNow
                  ? `<button class="btn btn-primary btn-xs" data-add-path="${escapeHtml(item.app_path)}">+ İzin Ver</button>`
                  : isAllowedNow
                  ? `<span class="tag running">İzin Verildi</span>`
                  : ""
              }
            </div>
          </div>
        `;
      })
      .join("");

    tbody.innerHTML = feed.events
      .slice(0, 80)
      .map((ev) => {
        const target = ev.remote_port > 0 ? `${ev.remote_ip}:${ev.remote_port}` : ev.remote_ip;
        const canAllow =
          ev.app_path.toLowerCase().endsWith(".exe") && !whitelisted.has(normPath(ev.app_path));
        return `
          <tr>
            <td><code>${escapeHtml(formatTime(ev.timestamp))}</code></td>
            <td title="${escapeHtml(ev.app_path)}"><strong>${escapeHtml(ev.exe_name)}</strong></td>
            <td><code>${escapeHtml(target)}</code></td>
            <td>${escapeHtml(ev.protocol)}</td>
            <td>${escapeHtml(ev.direction)}</td>
            <td>
              ${
                canAllow
                  ? `<button class="btn btn-secondary btn-xs" data-add-path="${escapeHtml(ev.app_path)}">+ İzin Ver</button>`
                  : `<span class="muted">-</span>`
              }
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function renderSettings(serviceInfo, status, sysCfg) {
    if (!sysCfg) return;
    $("opt-protect-system").checked = Boolean(sysCfg.protect_system_critical);
    $("opt-allow-dns").checked = Boolean(sysCfg.allow_dns);
    $("opt-allow-dhcp").checked = Boolean(sysCfg.allow_dhcp);
    $("opt-allow-icmp").checked = Boolean(sysCfg.allow_icmp);
    $("opt-allow-lan").checked = Boolean(sysCfg.allow_lan);
    $("opt-kill-tcp").checked = Boolean(sysCfg.kill_existing_tcp);

    const subDisabled = !sysCfg.protect_system_critical;
    $("opt-allow-dns").disabled = subDisabled;
    $("opt-allow-dhcp").disabled = subDisabled;
    $("opt-allow-icmp").disabled = subDisabled;

    $("set-svc-conn").textContent = serviceInfo?.pipe_connected ? "Bağlı (Aktif)" : "Bağlı Değil";
    $("set-svc-mode").textContent = status?.service_mode || "-";
    $("set-svc-installed").textContent = serviceInfo?.installed
      ? serviceInfo.running
        ? "Kurulu ve Çalışıyor"
        : "Kurulu (Durdurulmuş)"
      : "Kurulu Değil";
    $("set-svc-pid").textContent = status?.service_pid ? String(status.service_pid) : "-";
  }

  function drawBandwidthChart() {
    const canvas = $("bw-chart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 300;
    const h = canvas.clientHeight || 84;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Subtle horizontal grid lines
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = (h / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const pts = state.bwHistory;
    if (pts.length < 2) return;

    let maxVal = 128 * 1024; // minimum scale ~1 Mbps
    for (const p of pts) {
      if (p.down > maxVal) maxVal = p.down;
      if (p.up > maxVal) maxVal = p.up;
    }
    maxVal *= 1.15;

    const plotLine = (selector, stroke, fillTop) => {
      ctx.beginPath();
      const step = w / (state.maxBwPoints - 1);
      const offset = state.maxBwPoints - pts.length;
      pts.forEach((p, idx) => {
        const x = (offset + idx) * step;
        const y = h - 4 - (selector(p) / maxVal) * (h - 10);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Soft area fill
      const lastX = (offset + pts.length - 1) * step;
      const firstX = offset * step;
      ctx.lineTo(lastX, h);
      ctx.lineTo(firstX, h);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, fillTop);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.fill();
    };

    plotLine((p) => p.down, "#38bdf8", "rgba(56, 189, 248, 0.22)");
    plotLine((p) => p.up, "#a78bfa", "rgba(167, 139, 250, 0.16)");
  }

  // Actions
  async function toggleMasterLockdown() {
    if (state.busyMaster) return;
    const isActive = Boolean(state.snapshot?.status?.lockdown_active);
    const allowedCount = state.snapshot?.status?.allowed_app_count || 0;

    if (!isActive && allowedCount === 0) {
      toast(
        "İzinli listen boş! Tüm internetin kesilmemesi için önce en az bir uygulama ekle.",
        "error"
      );
      return;
    }

    state.busyMaster = true;
    renderAll();
    try {
      if (isActive) {
        await invoke("disable_lockdown");
        toast("İzolasyon kapatıldı — tüm uygulamalar normale döndü.", "success");
      } else {
        await invoke("enable_lockdown");
        toast("İzolasyon AKTİF! Sadece izinli uygulamalar internete çıkabiliyor.", "success");
      }
      await refreshDashboard();
    } catch (err) {
      toast(String(err), "error");
    } finally {
      state.busyMaster = false;
      renderAll();
    }
  }

  async function emergencyUnlock() {
    try {
      await invoke("disable_lockdown");
      toast("ACİL DURUM: Tüm ağ erişimi yeniden açıldı.", "success");
      await refreshDashboard();
    } catch (err) {
      toast(String(err), "error");
    }
  }

  async function addWhitelistApp(path, displayName = null) {
    try {
      await invoke("add_whitelist_app", { path, displayName });
      toast(`İzinli listeye eklendi: ${displayName || path.split("\\").pop()}`, "success");
      await refreshDashboard();
      renderRunningApps();
    } catch (err) {
      toast(String(err), "error");
    }
  }

  async function addWhitelistFolder(path) {
    try {
      const res = await invoke("add_whitelist_folder", { folderOrExePath: path });
      const added = res?.added_count ?? 0;
      toast(
        added > 0
          ? `Aynı klasörden ${added} yardımcı uygulama daha eklendi.`
          : "Bu klasördeki tüm uygun uygulamalar zaten listede.",
        "success"
      );
      await refreshDashboard();
    } catch (err) {
      toast(String(err), "error");
    }
  }

  async function removeWhitelistApp(path) {
    try {
      await invoke("remove_whitelist_app", { path });
      toast(`İzinli listeden kaldırıldı: ${path.split("\\").pop()}`, "info");
      await refreshDashboard();
      renderRunningApps();
    } catch (err) {
      toast(String(err), "error");
    }
  }

  async function toggleWhitelistApp(path, enabled) {
    try {
      await invoke("toggle_whitelist_app", { path, enabled });
      await refreshDashboard();
    } catch (err) {
      toast(String(err), "error");
    }
  }

  async function browseExeFiles() {
    try {
      let selected = null;
      if (window.__TAURI__?.dialog?.open) {
        selected = await window.__TAURI__.dialog.open({
          title: "İzin Verilecek Uygulamayı (.exe) Seç",
          multiple: true,
          filters: [{ name: "Windows Uygulaması", extensions: ["exe"] }],
        });
      } else {
        selected = await invoke("plugin:dialog|open", {
          options: {
            title: "İzin Verilecek Uygulamayı (.exe) Seç",
            multiple: true,
            filters: [{ name: "Windows Uygulaması", extensions: ["exe"] }],
          },
        });
      }
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      for (const p of paths) {
        if (typeof p === "string" && p.trim()) {
          await addWhitelistApp(p, null);
        }
      }
    } catch (err) {
      toast(`Dosya seçici hatası: ${err}`, "error");
    }
  }

  async function saveSystemProtection() {
    const config = {
      protect_system_critical: $("opt-protect-system").checked,
      allow_dns: $("opt-allow-dns").checked,
      allow_dhcp: $("opt-allow-dhcp").checked,
      allow_icmp: $("opt-allow-icmp").checked,
      allow_lan: $("opt-allow-lan").checked,
      kill_existing_tcp: $("opt-kill-tcp").checked,
    };
    try {
      await invoke("update_system_protection", { config });
      toast("Sistem koruma kuralları güncellendi.", "success");
      await refreshDashboard();
    } catch (err) {
      toast(String(err), "error");
    }
  }

  async function startStandaloneService() {
    toast("Yönetici izni isteniyor...", "info");
    try {
      await invoke("start_standalone_service");
      toast("Arka plan servisi başarıyla başlatıldı!", "success");
      await refreshDashboard();
    } catch (err) {
      toast(String(err), "error");
    }
  }

  async function installWindowsService() {
    toast("Windows Servisi kurulumu için yönetici izni isteniyor...", "info");
    try {
      const info = await invoke("install_windows_service");
      if (info?.pipe_connected) {
        toast("StreamLimitPCService kuruldu ve başlatıldı!", "success");
      } else {
        toast("Kurulum komutu gönderildi. Servis durumu yenileniyor...", "info");
      }
      await refreshDashboard();
    } catch (err) {
      toast(String(err), "error");
    }
  }

  async function uninstallWindowsService() {
    try {
      await invoke("uninstall_windows_service");
      toast("Windows Servisi kaldırma işlemi tamamlandı.", "info");
      await refreshDashboard();
    } catch (err) {
      toast(String(err), "error");
    }
  }

  async function stopService() {
    try {
      await invoke("stop_service");
      toast("Arka plan servisi durduruldu ve tüm filtreler temizlendi.", "info");
      await refreshDashboard();
    } catch (err) {
      toast(String(err), "error");
    }
  }

  // Profile Modal
  function openProfileModal() {
    $("input-profile-name").value = "";
    $("input-profile-desc").value = "";
    $("modal-profile").classList.remove("hidden");
    setTimeout(() => $("input-profile-name").focus(), 40);
  }

  function closeProfileModal() {
    $("modal-profile").classList.add("hidden");
  }

  async function submitNewProfile() {
    const name = $("input-profile-name").value.trim();
    const description = $("input-profile-desc").value.trim();
    if (!name) {
      toast("Lütfen bir profil adı gir.", "error");
      return;
    }
    try {
      await invoke("create_profile", {
        name,
        description,
        accent: state.modalAccent,
      });
      closeProfileModal();
      toast(`"${name}" profili oluşturuldu.`, "success");
      await refreshDashboard();
    } catch (err) {
      toast(String(err), "error");
    }
  }

  // Event Wiring
  function bindEvents() {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    $("service-pill").addEventListener("click", () => {
      if (!state.snapshot?.service_info?.pipe_connected) {
        switchView("settings");
      }
    });

    $("btn-master-toggle").addEventListener("click", toggleMasterLockdown);
    $("btn-emergency-unlock").addEventListener("click", emergencyUnlock);

    $("btn-banner-start").addEventListener("click", startStandaloneService);
    $("btn-banner-install").addEventListener("click", installWindowsService);

    $("btn-allow-vpn").addEventListener("click", async () => {
      for (const vpn of state.detectedVpnApps) {
        await addWhitelistApp(vpn.path, vpn.display_name);
      }
    });
    $("btn-dismiss-vpn").addEventListener("click", () => {
      state.vpnDismissed = true;
      renderVpnBanner();
    });

    $("btn-go-running").addEventListener("click", () => switchView("apps"));
    $("btn-browse-exe").addEventListener("click", browseExeFiles);
    $("btn-refresh-apps").addEventListener("click", () => refreshRunningApps(true));
    $("btn-clear-blocked").addEventListener("click", async () => {
      await invoke("clear_blocked_feed");
      await refreshDashboard();
    });

    // Running apps search & filter
    $("apps-search").addEventListener("input", (e) => {
      state.appsSearch = e.target.value;
      renderRunningApps();
    });

    $("apps-filter").addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.appsFilter = btn.dataset.filter;
      $("apps-filter")
        .querySelectorAll(".seg-btn")
        .forEach((b) => b.classList.toggle("active", b === btn));
      renderRunningApps();
    });

    // Profiles bar delegation
    $("profiles-bar").addEventListener("click", async (e) => {
      const delBtn = e.target.closest("[data-del-profile]");
      if (delBtn) {
        e.stopPropagation();
        const pid = delBtn.dataset.delProfile;
        try {
          await invoke("delete_profile", { profileId: pid });
          toast("Profil silindi.", "info");
          await refreshDashboard();
        } catch (err) {
          toast(String(err), "error");
        }
        return;
      }
      const chip = e.target.closest("[data-profile-id]");
      if (chip) {
        const pid = chip.dataset.profileId;
        if (pid === state.snapshot?.config?.active_profile_id) return;
        try {
          await invoke("set_active_profile", { profileId: pid });
          await refreshDashboard();
          renderRunningApps();
        } catch (err) {
          toast(String(err), "error");
        }
      }
    });

    // Delegated actions across whitelist / running apps / blocked feed
    document.body.addEventListener("click", (e) => {
      const emptyBtn = e.target.closest("[data-empty-action]");
      if (emptyBtn) {
        if (emptyBtn.dataset.emptyAction === "apps") switchView("apps");
        if (emptyBtn.dataset.emptyAction === "browse") browseExeFiles();
        return;
      }

      const addBtn = e.target.closest("[data-add-path]");
      if (addBtn) {
        addWhitelistApp(addBtn.dataset.addPath, addBtn.dataset.addName || null);
        return;
      }

      const folderBtn = e.target.closest("[data-add-folder]");
      if (folderBtn) {
        addWhitelistFolder(folderBtn.dataset.addFolder);
        return;
      }

      const remBtn = e.target.closest("[data-remove-path]");
      if (remBtn) {
        removeWhitelistApp(remBtn.dataset.removePath);
        return;
      }
    });

    $("whitelist-list").addEventListener("change", (e) => {
      const sw = e.target.closest("[data-toggle-path]");
      if (sw) {
        toggleWhitelistApp(sw.dataset.togglePath, sw.checked);
      }
    });

    // System Protection toggles
    [
      "opt-protect-system",
      "opt-allow-dns",
      "opt-allow-dhcp",
      "opt-allow-icmp",
      "opt-allow-lan",
      "opt-kill-tcp",
    ].forEach((id) => {
      $(id).addEventListener("change", saveSystemProtection);
    });

    // Service management buttons
    $("btn-svc-install").addEventListener("click", installWindowsService);
    $("btn-svc-standalone").addEventListener("click", startStandaloneService);
    $("btn-svc-stop").addEventListener("click", stopService);
    $("btn-svc-uninstall").addEventListener("click", uninstallWindowsService);

    // Profile modal
    $("btn-new-profile").addEventListener("click", openProfileModal);
    $("btn-close-modal").addEventListener("click", closeProfileModal);
    $("btn-cancel-profile").addEventListener("click", closeProfileModal);
    $("btn-save-profile").addEventListener("click", submitNewProfile);
    $("input-profile-name").addEventListener("keydown", (e) => {
      if (e.key === "Enter") submitNewProfile();
      if (e.key === "Escape") closeProfileModal();
    });

    $("color-swatches").addEventListener("click", (e) => {
      const sw = e.target.closest(".swatch");
      if (!sw) return;
      state.modalAccent = sw.dataset.color;
      $("color-swatches")
        .querySelectorAll(".swatch")
        .forEach((b) => b.classList.toggle("active", b === sw));
    });

    // Emergency keyboard shortcut: Ctrl + Shift + U
    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "u") {
        e.preventDefault();
        if (state.snapshot?.status?.lockdown_active) {
          emergencyUnlock();
        }
      }
    });

    // Drag & Drop .exe files onto window
    if (window.__TAURI__?.event?.listen) {
      window.__TAURI__.event.listen("exe-dropped", async (event) => {
        const paths = Array.isArray(event.payload) ? event.payload : [];
        for (const p of paths) {
          await addWhitelistApp(p, null);
        }
      });
    }
  }

  // Bootstrap
  async function init() {
    bindEvents();
    await refreshDashboard();
    await refreshRunningApps(true);

    // Fast live dashboard + bandwidth + blocked feed polling (1.2s)
    setInterval(refreshDashboard, 1200);
    // Running apps refresh every 5s when on Apps tab, or 12s in background
    setInterval(() => {
      refreshRunningApps(state.view === "apps");
    }, 5000);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
