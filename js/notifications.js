// CHUÔNG THÔNG BÁO (backend/services/notify.js, /api/notifications)
// - Chấm đỏ = số thông báo máy NÀY chưa đọc (mỗi máy đọc riêng).
// - "Đã xử lý": chung cho mọi máy -> biến khỏi danh sách đang chờ trên tất cả các máy.
// - Mức khẩn (critical): máy chưa bấm "Đã biết" thì hiện hộp nhắc giữa màn hình.
// - "Ai đã đọc": xem máy nào đã đọc / chưa đọc.
// - "Gửi thông báo": nhắn cho mọi máy (vd. "Hết giấy in bill").
import { API_URL } from "./api/config.js";
import { onSocketEvents, getSocket } from "./api/socket.js";
import { showCustomAlert } from "./alert.js";
import { escapeHtml as e } from "./utils/utils.js";

const $ = (id) => document.getElementById(id);
let state = { items: [], handled: [], unread: 0 };
let tab = "open"; // open | handled
let openReaders = null; // id thông báo đang xem "ai đã đọc"
let critShown = null; // id thông báo khẩn đang hiện hộp nhắc
const critSkipped = new Set(); // bấm "Để sau": không hiện lại cho tới lần tải trang sau

async function api(path = "", { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}/notifications${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Không kết nối được máy chủ.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `Máy chủ báo lỗi ${res.status}.`);
  return data;
}

const p2 = (n) => String(n).padStart(2, "0");
function ago(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 60) return "vừa xong";
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`;
  return `${p2(d.getHours())}:${p2(d.getMinutes())} ${p2(d.getDate())}/${p2(d.getMonth() + 1)}`;
}
const LV = {
  info: { icon: "fa-circle-info", name: "Thông tin" },
  warning: { icon: "fa-triangle-exclamation", name: "Cảnh báo" },
  critical: { icon: "fa-bell", name: "Khẩn" },
};

// ---------------- Khung HTML ----------------
function mount() {
  const host = document.querySelector(".top-header .header-right");
  if (!host || $("nt-bell")) return false;
  host.insertAdjacentHTML(
    "afterbegin",
    `<div class="nt-wrap">
      <button type="button" class="nt-bell" id="nt-bell" title="Thông báo" aria-haspopup="true" aria-expanded="false">
        <i class="fa-solid fa-bell"></i><span class="nt-count" id="nt-count" hidden>0</span>
      </button>
      <div class="nt-panel" id="nt-panel" hidden>
        <div class="nt-head">
          <b>Thông báo</b>
          <div class="nt-head-act">
            <button type="button" class="nt-link" id="nt-read-all">Đọc hết</button>
            <button type="button" class="nt-link" id="nt-compose-btn"><i class="fa-solid fa-paper-plane"></i> Gửi</button>
          </div>
        </div>
        <form class="nt-compose" id="nt-compose" hidden>
          <input type="text" id="nt-c-title" maxlength="255" placeholder="Nội dung gửi cho mọi máy (vd. Hết giấy in bill)" />
          <div class="nt-compose-row">
            <select id="nt-c-level">
              <option value="info">Thông tin</option>
              <option value="warning">Cảnh báo (gửi cả Telegram)</option>
              <option value="critical">Khẩn (mọi máy phải bấm Đã biết)</option>
            </select>
            <button type="submit" class="nt-btn primary">Gửi</button>
          </div>
        </form>
        <div class="nt-tabs">
          <button type="button" data-nt-tab="open" class="on">Đang chờ <span id="nt-open-n"></span></button>
          <button type="button" data-nt-tab="handled">Đã xử lý</button>
        </div>
        <div class="nt-list" id="nt-list"></div>
      </div>
    </div>`,
  );
  document.querySelector(".app-container")?.insertAdjacentHTML(
    "beforeend",
    `<div class="nt-crit" id="nt-crit" hidden role="alertdialog" aria-modal="true">
      <div class="nt-crit-box">
        <div class="nt-crit-icon"><i class="fa-solid fa-triangle-exclamation"></i></div>
        <div class="nt-crit-tag">THÔNG BÁO KHẨN</div>
        <h3 id="nt-crit-title"></h3>
        <p id="nt-crit-body"></p>
        <small id="nt-crit-meta"></small>
        <div class="nt-crit-act">
          <button type="button" class="nt-btn" id="nt-crit-later">Để sau</button>
          <button type="button" class="nt-btn" id="nt-crit-handle">Đã xử lý xong</button>
          <button type="button" class="nt-btn danger" id="nt-crit-ok">Đã biết</button>
        </div>
      </div>
    </div>
    <div class="nt-toasts" id="nt-toasts"></div>`,
  );
  return true;
}

// ---------------- Vẽ ----------------
function renderCount() {
  const c = $("nt-count");
  if (!c) return;
  c.hidden = !state.unread;
  c.textContent = state.unread > 99 ? "99+" : String(state.unread);
  $("nt-bell").classList.toggle("has", state.unread > 0);
  $("nt-bell").classList.toggle("crit", state.items.some((x) => x.level === "critical" && !x.read_at));
  $("nt-open-n").textContent = state.items.length ? `(${state.items.length})` : "";
}

function itemHtml(n) {
  const lv = LV[n.level] || LV.info;
  const unread = tab === "open" && !n.read_at;
  return `<div class="nt-item lv-${e(n.level)}${unread ? " unread" : ""}" data-id="${n.id}">
    <div class="nt-ico"><i class="fa-solid ${lv.icon}"></i></div>
    <div class="nt-main">
      <div class="nt-title">${e(n.title)}</div>
      ${n.body ? `<div class="nt-body">${e(n.body)}</div>` : ""}
      <div class="nt-meta">${e(ago(n.created_at))}${n.created_by ? ` · ${e(n.created_by)}` : ""}${
        n.handled_at ? ` · <span class="nt-ok"><i class="fa-solid fa-check"></i> ${e(n.handled_by || "?")} xử lý ${e(ago(n.handled_at))}</span>` : ""
      }</div>
      <div class="nt-act">
        ${n.link ? `<button type="button" class="nt-link" data-nt-go="${n.id}">Mở</button>` : ""}
        ${tab === "open" ? `<button type="button" class="nt-link" data-nt-handle="${n.id}">Đã xử lý</button>` : ""}
        ${unread ? `<button type="button" class="nt-link" data-nt-read="${n.id}">Đã đọc</button>` : ""}
        <button type="button" class="nt-link" data-nt-readers="${n.id}">Ai đã đọc?</button>
      </div>
      ${openReaders?.id === n.id ? readersHtml(openReaders) : ""}
    </div>
  </div>`;
}

function readersHtml(r) {
  if (r.loading) return `<div class="nt-readers">Đang tải...</div>`;
  if (r.error) return `<div class="nt-readers err">${e(r.error)}</div>`;
  const read = r.read.map((x) => `<li><i class="fa-solid fa-check"></i> ${e(x.reader_name || x.reader)} <small>${e(ago(x.read_at))}</small></li>`).join("");
  const unread = r.unread.map((x) => `<li class="no"><i class="fa-regular fa-circle"></i> ${e(x.reader_name)}</li>`).join("");
  return `<div class="nt-readers"><ul>${read || '<li class="no">Chưa máy nào đọc</li>'}${unread}</ul></div>`;
}

function renderList() {
  const box = $("nt-list");
  if (!box) return;
  const list = tab === "open" ? state.items : state.handled;
  // Đang chờ: khẩn trước, rồi chưa đọc, rồi mới nhất
  const rank = { critical: 0, warning: 1, info: 2 };
  const sorted = tab === "open" ? [...list].sort((a, b) => !!a.read_at - !!b.read_at || rank[a.level] - rank[b.level] || b.id - a.id) : list;
  box.innerHTML = sorted.length
    ? sorted.map(itemHtml).join("")
    : `<div class="nt-empty"><i class="fa-regular fa-bell-slash"></i>${tab === "open" ? "Không có thông báo nào đang chờ" : "Chưa có gì"}</div>`;
  document.querySelectorAll("[data-nt-tab]").forEach((b) => b.classList.toggle("on", b.dataset.ntTab === tab));
}

function render() {
  renderCount();
  if (!$("nt-panel")?.hidden) renderList();
  showCritical();
}

// ---------------- Thông báo khẩn: hộp nhắc giữa màn hình ----------------
function showCritical() {
  const box = $("nt-crit");
  if (!box) return;
  const n = state.items.find((x) => x.level === "critical" && !x.read_at && !critSkipped.has(x.id));
  if (!n) {
    box.hidden = true;
    critShown = null;
    return;
  }
  critShown = n.id;
  $("nt-crit-title").textContent = n.title;
  $("nt-crit-body").textContent = n.body || "";
  $("nt-crit-meta").textContent = `${ago(n.created_at)}${n.created_by ? ` · ${n.created_by}` : ""}`;
  box.hidden = false;
}

// ---------------- Thông báo nhỏ góc màn hình (info / warning mới tới) ----------------
function toast(n) {
  const host = $("nt-toasts");
  if (!host) return;
  const lv = LV[n.level] || LV.info;
  const el = document.createElement("div");
  el.className = `nt-toast lv-${n.level}`;
  el.innerHTML = `<i class="fa-solid ${lv.icon}"></i><div><b>${e(n.title)}</b>${n.body ? `<span>${e(n.body)}</span>` : ""}</div>`;
  el.addEventListener("click", () => {
    el.remove();
    openPanel(true);
  });
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 300);
  }, n.level === "warning" ? 8000 : 5000);
}

// ---------------- Dữ liệu ----------------
let loading = null;
async function refresh() {
  if (loading) return loading;
  loading = (async () => {
    try {
      const d = await api();
      state = { items: d.items || [], handled: d.handled || [], unread: d.unread || 0 };
      render();
    } catch {
      /* mất kết nối: giữ nguyên, lần sau thử lại */
    } finally {
      loading = null;
    }
  })();
  return loading;
}

async function markRead(ids) {
  try {
    await api("/read", { method: "POST", body: { ids } });
  } catch (err) {
    showCustomAlert(err.message, "error", "Thông báo");
  }
  await refresh();
}

async function handle(id) {
  try {
    await api(`/${id}/handle`, { method: "POST" });
  } catch (err) {
    showCustomAlert(err.message, "error", "Thông báo");
  }
  await refresh();
}

async function showReaders(id) {
  if (openReaders?.id === id) {
    openReaders = null;
    return renderList();
  }
  openReaders = { id, loading: true };
  renderList();
  try {
    const d = await api(`/${id}/readers`);
    if (openReaders?.id === id) openReaders = { id, read: d.read || [], unread: d.unread || [] };
  } catch (err) {
    if (openReaders?.id === id) openReaders = { id, error: err.message };
  }
  renderList();
}

function go(n) {
  if (!n?.link) return;
  const [page, anchor] = String(n.link).split("#");
  const item = document.querySelector(`.sidebar .menu-item[data-target="${CSS.escape(page)}"]`);
  item?.click();
  if (anchor) setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth", block: "start" }), 350);
  openPanel(false);
}

function openPanel(open) {
  const p = $("nt-panel");
  if (!p) return;
  p.hidden = !open;
  $("nt-bell").setAttribute("aria-expanded", String(open));
  if (open) {
    renderList();
    refresh();
  } else openReaders = null;
}

// ---------------- Khởi động ----------------
export function initNotifications() {
  if (!mount()) return;

  document.addEventListener("click", (ev) => {
    const t = ev.target;
    if (t.closest("#nt-bell")) return openPanel($("nt-panel").hidden);
    if (!t.closest(".nt-wrap")) {
      if (!$("nt-panel").hidden) openPanel(false);
      return;
    }
    const tabBtn = t.closest("[data-nt-tab]");
    if (tabBtn) {
      tab = tabBtn.dataset.ntTab;
      openReaders = null;
      return renderList();
    }
    if (t.closest("#nt-read-all")) return markRead("all");
    if (t.closest("#nt-compose-btn")) {
      $("nt-compose").hidden = !$("nt-compose").hidden;
      if (!$("nt-compose").hidden) $("nt-c-title").focus();
      return;
    }
    const b = t.closest("[data-nt-go],[data-nt-handle],[data-nt-read],[data-nt-readers]");
    if (!b) return;
    const id = Number(b.dataset.ntGo || b.dataset.ntHandle || b.dataset.ntRead || b.dataset.ntReaders);
    const n = [...state.items, ...state.handled].find((x) => x.id === id);
    if (b.dataset.ntGo) {
      if (n && !n.read_at) markRead([id]);
      return go(n);
    }
    if (b.dataset.ntHandle) return handle(id);
    if (b.dataset.ntRead) return markRead([id]);
    if (b.dataset.ntReaders) return showReaders(id);
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !$("nt-panel").hidden) openPanel(false);
  });

  $("nt-compose").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const title = $("nt-c-title").value.trim();
    if (!title) return $("nt-c-title").focus();
    const btn = ev.submitter || $("nt-compose").querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      await api("", { method: "POST", body: { title, level: $("nt-c-level").value } });
      $("nt-c-title").value = "";
      $("nt-c-level").value = "info";
      $("nt-compose").hidden = true;
      await refresh();
    } catch (err) {
      showCustomAlert(err.message, "error", "Gửi thông báo");
    } finally {
      btn.disabled = false;
    }
  });

  $("nt-crit-ok").addEventListener("click", () => critShown && markRead([critShown]));
  $("nt-crit-handle").addEventListener("click", () => critShown && handle(critShown));
  $("nt-crit-later").addEventListener("click", () => {
    if (critShown) critSkipped.add(critShown);
    showCritical();
  });

  let timer = null;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 300);
  };
  onSocketEvents({
    "notify:new": (n) => {
      if (n && n.level !== "critical") toast(n);
      soon();
    },
    "notify:handled": soon,
    connect: soon, // vừa kết nối / kết nối lại: lấy thông báo chưa đọc
  });
  getSocket().catch(() => {});
  setInterval(() => {
    if (!$("nt-panel").hidden) renderList(); // cập nhật "x phút trước"
    refresh();
  }, 120000);
  refresh();
}
