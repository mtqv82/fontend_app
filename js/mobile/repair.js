// Tab "Sửa chữa" của app điện thoại: xem phiếu nhận máy sửa đang còn ở tiệm và chụp / gửi ảnh vào phiếu.
// (Chỉ xem + thêm ảnh; sửa phiếu, đổi trạng thái làm trên máy tính.) Máy chủ: backend/controllers/repair.ctrl.js
import { API_URL, BASE_URL, withAuth } from "../api/config.js";
import { getSocket } from "../api/socket.js";
import { shrinkImage } from "./images.js";
import { showToast, openViewer, closeViewer, viewerOpen, contactBtns, handleContactClick, contactBar } from "./ui.js";
import { escapeHtml as e } from "../utils/utils.js";

const $ = (id) => document.getElementById(id);
const TAB_KEY = "qvm_tab";
const STATUS = {
  RECEIVED: { label: "Đã nhận máy", tone: "tone-new" },
  REPAIRING: { label: "Đang sửa", tone: "tone-proc" },
  DONE: { label: "Sửa xong, chờ trả", tone: "tone-ready" },
};

let items = [];
let state = "loading"; // loading | ok | error
let errMsg = "";
let query = "";
let seq = 0;
let current = null; // phiếu đang mở
let busy = 0; // số ảnh đang gửi
let listScroll = 0;

const imgSrc = (name) => withAuth(`${BASE_URL}/uploads/repairs/${encodeURIComponent(name)}`);
const p2 = (n) => String(n).padStart(2, "0");
const ddmm = (d) => (d ? `${p2(new Date(d).getDate())}/${p2(new Date(d).getMonth() + 1)}` : "");
const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d");
const isLate = (t) => !!t.promised_at && t.status !== "DONE" && t.promised_at < new Date().toISOString().slice(0, 10);

async function api(path, opt) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, opt);
  } catch {
    throw new Error("Mất kết nối tới máy tính");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Lỗi máy chủ (${res.status})`);
  return data;
}

// ================== Tab ==================
function setTab(tab) {
  const rep = tab === "repair";
  sessionStorage.setItem(TAB_KEY, tab);
  document.querySelectorAll("#m-tabs [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $("view-list").querySelector(".m-tools").hidden = rep;
  $("list").hidden = rep;
  $("repair-box").hidden = !rep;
  $("list-title").textContent = rep ? "Phiếu sửa chữa" : "Phiếu bảo hành";
  if (rep) loadRepairs();
}
const activeTab = () => (!$("repair-box").hidden ? "repair" : "warranty");

// ================== Danh sách ==================
function cardHtml(t) {
  const st = STATUS[t.status] || STATUS.RECEIVED;
  const late = isLate(t);
  const thumb = t.images?.[0];
  return `<a class="m-ticket ${st.tone}${late ? " overdue" : ""}${thumb ? " has-thumb" : ""}" href="#sua-${t.id}" data-rid="${t.id}">
    <div class="mt-head"><span class="mt-code">${e(t.code)}</span><span class="m-badge ${st.tone}">${e(st.label)}</span></div>
    ${thumb ? `<img class="mt-thumb" src="${e(imgSrc(thumb))}" loading="lazy" alt="" />` : ""}
    <div class="mt-product">${e(t.device)}</div>
    ${t.issue ? `<div class="mt-issue">${e(t.issue)}</div>` : ""}
    <div class="mt-cus"><i class="fa-solid fa-user"></i><b>${e(t.customer_name)}</b>${t.customer_phone ? `<span>· ${e(t.customer_phone)}</span>` : ""}</div>
    <div class="mt-foot">
      ${t.promised_at ? `<span class="${late ? "late" : ""}"><i class="fa-regular fa-clock"></i> ${late ? "Quá hẹn " : "Hẹn "}${ddmm(t.promised_at)}</span>` : `<span><i class="fa-regular fa-clock"></i> Chưa hẹn trả</span>`}
      ${t.images?.length ? `<span class="imgs"><i class="fa-regular fa-image"></i> ${t.images.length}</span>` : ""}
      ${contactBtns(t.customer_phone)}
    </div></a>`;
}

export const isRepairTab = () => !$("repair-box").hidden;
export const reloadRepairs = () => loadRepairs();

function renderList() {
  const lateN = items.filter(isLate).length;
  $("tab-n-repair").hidden = !lateN;
  $("tab-n-repair").textContent = lateN;
  const box = $("repair-list");
  if (!items.length && state === "loading") return void (box.innerHTML = '<div class="m-skel"></div>'.repeat(3));
  if (!items.length && state === "error")
    return void (box.innerHTML = `<div class="m-empty err"><i class="fa-solid fa-wifi"></i><b>Không kết nối được máy tính</b><p>${e(errMsg)}</p><button type="button" class="m-btn" data-ract="reload">Thử lại</button></div>`);
  const words = norm(query).split(/\s+/).filter(Boolean);
  const shown = items.filter((t) => {
    const hay = norm([t.code, t.customer_name, t.customer_phone, t.device, t.device_serial, t.issue].join(" "));
    return words.every((w) => hay.includes(w));
  });
  if (!shown.length)
    return void (box.innerHTML = `<div class="m-empty"><i class="fa-solid fa-mug-hot"></i><b>${query.trim() ? `Không tìm thấy "${e(query.trim())}"` : "Không có máy nào đang sửa"}</b></div>`);
  box.innerHTML = shown.map(cardHtml).join("");
}

async function loadRepairs() {
  const my = ++seq;
  try {
    const data = await api("/repairs?status=open");
    if (my !== seq) return;
    items = data.items || [];
    state = "ok";
  } catch (err) {
    if (my !== seq) return;
    errMsg = err.message;
    if (items.length) showToast(`Không tải lại được: ${err.message}`, "err");
    else state = "error";
  }
  renderList();
}

// ================== Chi tiết: ảnh ==================
function renderDetail() {
  const t = current;
  if (!t) return;
  const st = STATUS[t.status] || { label: t.status, tone: "tone-new" };
  $("r-code").textContent = t.code || "…";
  $("r-badge").className = `m-badge ${st.tone}`;
  $("r-badge").textContent = st.label;
  const row = (k, v) => (v ? `<div class="r-row"><small>${k}</small><b>${e(v)}</b></div>` : "");
  $("r-info").innerHTML =
    `<div class="m-hero"><b>${e(t.device || "")}</b>${t.device_serial ? `<span><i class="fa-solid fa-barcode"></i> ${e(t.device_serial)}</span>` : ""}</div>
    <div class="m-info-cus"><span class="m-avatar">${e((t.customer_name || "K")[0].toUpperCase())}</span>
      <div><b>${e(t.customer_name || "Khách lẻ")}</b><span>${e(t.customer_phone || "Không có số điện thoại")}</span></div>
      </div>` + contactBar(t.customer_phone) +
    row("Phụ kiện", t.accessories) + row("Tình trạng lúc nhận", t.condition_note) +
    row("Lỗi khách báo", t.issue) + row("Hẹn trả", t.promised_at && ddmm(t.promised_at)) + row("Đã làm", t.work_note);
  renderGallery();
}

function renderGallery() {
  const list = current?.images || [];
  $("r-img-sum").textContent = busy ? `đang gửi ${busy} ảnh…` : list.length ? `${list.length} ảnh` : "";
  $("r-gallery").innerHTML = list.length
    ? list.map((n, i) => `<button type="button" class="m-thumb" data-rview="${i}"><img src="${e(imgSrc(n))}" loading="lazy" alt="Ảnh ${i + 1}" /></button>`).join("")
    : '<div class="m-gallery-empty">Chưa có ảnh. Chụp tình trạng máy để lưu vào phiếu.</div>';
  document.querySelectorAll("#r-photo-btns label").forEach((l) => l.classList.toggle("disabled", !!busy));
}

async function sendFiles(files) {
  const t = current;
  const list = [...files].filter((f) => !f.type || f.type.startsWith("image/"));
  if (!t || !list.length) return;
  busy += list.length;
  renderGallery();
  let ok = 0;
  let lastErr = "";
  for (const f of list) {
    try {
      const small = await shrinkImage(f);
      const fd = new FormData();
      fd.append("image", small, small.name || "anh.jpg");
      const r = await api(`/repairs/${t.id}/images`, { method: "POST", body: fd });
      t.images = r.images;
      const inList = items.find((x) => x.id === t.id);
      if (inList) inList.images = r.images;
      ok++;
    } catch (err) {
      lastErr = err.message;
    }
    busy--;
    if (current === t) renderGallery();
  }
  if (ok) showToast(`Đã gửi ${ok} ảnh vào phiếu ${t.code}`);
  if (lastErr) showToast(`${list.length - ok} ảnh chưa gửi được: ${lastErr}`, "err", 4500);
  renderList();
}

// ================== Mở / đóng phiếu ==================
function showView(detail) {
  $("view-list").hidden = detail;
  $("view-repair").hidden = !detail;
}

async function openRepair(id, { push = true } = {}) {
  id = Number(id);
  if (push) {
    listScroll = window.scrollY;
    history.pushState({ r: id }, "", `#sua-${id}`);
  }
  const known = items.find((x) => x.id === id);
  current = known ? { ...known } : { id, code: "", status: "RECEIVED", images: [] };
  showView(true);
  window.scrollTo(0, 0);
  renderDetail();
  try {
    const fresh = await api(`/repairs/${id}`);
    if (current?.id !== id) return;
    current = { ...current, ...fresh };
    renderDetail();
  } catch (err) {
    if (current?.id !== id) return;
    if (!known) {
      showToast(err.message, "err", 4000);
      goBack();
    } else showToast("Chưa tải được bản mới nhất từ máy tính", "err");
  }
}
function showRepairList() {
  current = null;
  showView(false);
  setTab("repair");
  window.scrollTo(0, listScroll);
}
function goBack() {
  if (history.state?.r) history.back();
  else showRepairList();
}

// ================== Khởi động ==================
export function initRepair() {
  document.querySelectorAll("#m-tabs [data-tab]").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
  $("btn-reload").addEventListener("click", () => activeTab() === "repair" && loadRepairs());
  $("r-q").addEventListener("input", (ev) => {
    query = ev.target.value;
    $("r-q-clear").hidden = !query;
    renderList();
  });
  $("r-q").addEventListener("keydown", (ev) => ev.key === "Enter" && ev.target.blur());
  $("r-q-clear").addEventListener("click", () => {
    $("r-q").value = query = "";
    $("r-q-clear").hidden = true;
    renderList();
  });
  $("repair-list").addEventListener("click", (ev) => {
    if (handleContactClick(ev)) return;
    const card = ev.target.closest("[data-rid]");
    if (card) {
      ev.preventDefault();
      return openRepair(card.dataset.rid);
    }
    if (ev.target.closest("[data-ract=reload]")) {
      state = "loading";
      renderList();
      loadRepairs();
    }
  });
  $("r-back").addEventListener("click", goBack);
  for (const id of ["r-file-camera", "r-file-pick"]) {
    $(id).addEventListener("change", (ev) => {
      const files = [...ev.target.files];
      ev.target.value = "";
      sendFiles(files);
    });
  }
  $("r-gallery").addEventListener("click", (ev) => {
    const v = ev.target.closest("[data-rview]");
    if (!v || !current) return;
    history.pushState({ ...(history.state || {}), v: 1 }, "");
    openViewer(current.images.map(imgSrc), Number(v.dataset.rview));
  });
  window.addEventListener("popstate", (ev) => {
    const st = ev.state || {};
    if (viewerOpen()) return; // mobile.js đóng ảnh
    if (st.r) {
      if (current?.id !== Number(st.r)) openRepair(st.r, { push: false });
    } else if (!$("view-repair").hidden) showRepairList();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && activeTab() === "repair" && !$("view-list").hidden) loadRepairs();
  });
  // Máy tính / máy khác sửa phiếu hay thêm ảnh -> làm mới
  getSocket()
    .then((socket) => {
      let timer = null;
      socket.on("repairs:changed", (p) => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          if (activeTab() === "repair" && !$("view-list").hidden) loadRepairs();
          if (current && (!p?.id || p.id === current.id) && !busy) {
            try {
              current = { ...current, ...(await api(`/repairs/${current.id}`)) };
              renderDetail();
            } catch {}
          }
        }, 400);
      });
    })
    .catch(() => {});

  renderList();
  loadRepairs(); // lấy số phiếu quá hẹn cho dấu đỏ trên tab
  if (sessionStorage.getItem(TAB_KEY) === "repair") setTab("repair");
  const m = /^#sua-(\d+)$/.exec(location.hash);
  if (m) {
    setTab("repair");
    history.replaceState({}, "", location.pathname + location.search);
    history.pushState({ r: Number(m[1]) }, "", `#sua-${m[1]}`);
    openRepair(Number(m[1]), { push: false });
  }
}
