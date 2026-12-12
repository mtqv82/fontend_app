// Trang "Sửa chữa & Dịch vụ":
//  - Phiếu sửa chữa: nhận máy khách gửi -> in biên nhận -> đang sửa -> sửa xong -> "Tính tiền & trả máy" (mở Bán hàng,
//    hóa đơn có dòng dịch vụ + linh kiện, thanh toán xong phiếu tự chuyển "Đã trả máy") hoặc trả máy không thu tiền.
//  - Danh sách dịch vụ (sửa máy, vệ sinh tra keo, cài Win...) để chọn nhanh ở Bán hàng, giá lẻ / giá thợ.
//  - Doanh thu dịch vụ theo khoảng ngày.
// Máy chủ: backend/controllers/repair.ctrl.js, service.ctrl.js. Bán hàng: js/pos/pos-service.js
import * as api from "./api/services.js";
import { watchEditing } from "./editing.js";
import { CLIENT_ID, CUSTOM_CODE } from "./api/services.js";
import { onSocketEvents } from "./api/socket.js";
import { getSettings } from "./api/warranties.js";
import { fetchCustomers } from "./api/customers.js";
import { showCustomAlert, showConfirm } from "./alert.js";
import { escapeHtml as e, fmtMoney, parseMoney } from "./utils/utils.js";
import { printHtml } from "./utils/print.js";
import { bindMoneyInput } from "./pos/pos-debt-pay.js";

const $ = (id) => document.getElementById(id);
const TAB_KEY = "qv_sv_tab";

const STATUS = {
  RECEIVED: { label: "Đã nhận máy", icon: "fa-inbox" },
  REPAIRING: { label: "Đang sửa", icon: "fa-screwdriver-wrench" },
  DONE: { label: "Sửa xong, chờ trả", icon: "fa-circle-check" },
  RETURNED: { label: "Đã trả máy", icon: "fa-handshake" },
  CANCELLED: { label: "Đã hủy", icon: "fa-ban" },
};
const STEPS = ["RECEIVED", "REPAIRING", "DONE"]; // máy còn ở tiệm
const isOpen = (t) => STEPS.includes(t.status);
const CHIPS = [
  ["open", "Máy đang ở tiệm"],
  ["late", "Quá hẹn"], // chỉ hiện khi có
  ["RECEIVED", "Đã nhận"],
  ["REPAIRING", "Đang sửa"],
  ["DONE", "Sửa xong, chờ trả"],
  ["closed", "Đã trả máy"],
  ["all", "Tất cả"],
];
// Bấm để thêm nhanh vào ô "Lỗi khách báo"
const ISSUE_QUICK = ["Vệ sinh + tra keo", "Cài lại Win", "Cài phần mềm", "Không lên nguồn", "Không lên hình", "Chạy chậm", "Nóng, tự tắt", "Lỗi bàn phím", "Pin / sạc", "Nâng cấp RAM / SSD"];
// Gợi ý tên khi thêm dịch vụ (chỉ điền tên, giá cửa hàng tự nhập)
const SERVICE_SUGGEST = [
  "Cài Windows",
  "Cài phần mềm",
  "Vệ sinh laptop + tra keo tản nhiệt",
  "Vệ sinh PC + tra keo tản nhiệt",
  "Sửa laptop",
  "Sửa PC",
  "Thay màn hình laptop",
  "Thay bàn phím laptop",
  "Cứu dữ liệu",
  "Lắp ráp PC",
];

const S = {
  ready: false,
  tab: "repairs",
  status: "open",
  q: "",
  repairs: [],
  counts: null,
  repairsLoaded: false,
  services: [],
  servicesLoaded: false,
  svcAll: false,
  svcQ: "",
  preset: "month",
  modal: null, // { el, dirty(), ... }
  customers: null,
};

// ---------------- Định dạng ----------------
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
function fmtTime(s) {
  const d = new Date(s);
  if (!s || isNaN(d)) return "";
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
const fmtDay = (s) => (/^\d{4}-\d{2}-\d{2}/.test(s || "") ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "");
const money = (n) => `${fmtMoney(n)} ₫`;
const fold = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
const phoneDigits = (s) => String(s || "").replace(/\D/g, "");
/** Số ngày quá hẹn (chỉ tính máy chưa sửa xong, như máy chủ) */
function lateDays(t) {
  if (!["RECEIVED", "REPAIRING"].includes(t.status) || !t.promised_at || t.promised_at >= today()) return 0;
  return Math.round((new Date(`${today()}T00:00:00`) - new Date(`${t.promised_at}T00:00:00`)) / 86400000);
}
const badge = (status) =>
  `<span class="sv-badge st-${status.toLowerCase()}"><i class="fa-solid ${STATUS[status]?.icon || "fa-circle"}"></i> ${e(STATUS[status]?.label || status)}</span>`;
const loadingRow = (cols) => `<tr><td colspan="${cols}" class="sv-loading"><i class="fa-solid fa-spinner fa-spin"></i> Đang tải...</td></tr>`;
const errorRow = (cols, msg, retry) =>
  `<tr><td colspan="${cols}"><div class="sv-empty is-error"><i class="fa-solid fa-plug-circle-xmark"></i><b>${e(msg)}</b>
    <button type="button" class="qp-btn qp-btn-ghost qp-btn-sm" data-sv-retry="${retry}">Thử lại</button></div></td></tr>`;

// ================= KHUNG TRANG =================
export async function loadServicesHTML() {
  try {
    const res = await fetch("./components/services.html");
    if (!res.ok) throw new Error(res.statusText);
    const box = $("page-services");
    if (!box) return;
    box.innerHTML = await res.text();
    try {
      const t = sessionStorage.getItem(TAB_KEY);
      if (["repairs", "services", "report"].includes(t)) S.tab = t;
    } catch {}
    bind();
    setPreset("month", { load: false });
    S.ready = true;
  } catch (err) {
    console.error("Lỗi tải trang Sửa chữa & Dịch vụ:", err);
  }
}

/** Mở trang (bấm menu): nạp lại phiếu sửa + dịch vụ (ít dữ liệu), báo cáo nếu đang xem */
export function refreshServicesPage() {
  if (!S.ready) return;
  showTab(S.tab, { load: false });
  loadRepairs();
  loadServiceList();
  if (S.tab === "report") loadReport();
}

const pageActive = () => $("page-services")?.classList.contains("active");

function showTab(tab, { load = true } = {}) {
  S.tab = tab;
  try {
    sessionStorage.setItem(TAB_KEY, tab);
  } catch {}
  document.querySelectorAll(".sv-tabs [data-sv-tab]").forEach((b) => {
    const on = b.dataset.svTab === tab;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  $("sv-view-repairs").hidden = tab !== "repairs";
  $("sv-view-services").hidden = tab !== "services";
  $("sv-view-report").hidden = tab !== "report";
  if (!load) return;
  if (tab === "repairs") loadRepairs();
  else if (tab === "services") loadServiceList();
  else loadReport();
}

// ================= PHIẾU SỬA CHỮA =================
let repairSeq = 0;
async function loadRepairs() {
  const tb = $("sv-repairs");
  const seq = ++repairSeq;
  if (!S.repairsLoaded) tb.innerHTML = loadingRow(7);
  try {
    const data = await api.fetchRepairs(S.status, S.q);
    if (seq !== repairSeq) return; // đã có lần nạp mới hơn (đổi lọc / gõ tìm)
    S.repairs = data.items || [];
    S.counts = data.counts || null;
    S.repairsLoaded = true;
    renderChips();
    renderRepairs();
  } catch (err) {
    if (seq !== repairSeq) return;
    tb.innerHTML = errorRow(7, err.message, "repairs");
  }
}

function renderChips() {
  const c = S.counts || {};
  $("sv-tab-open").textContent = c.open ? c.open : "";
  $("sv-status-chips").innerHTML = CHIPS.filter(([k]) => k !== "late" || c.late || S.status === "late")
    .map(([k, label]) => {
      const n = k === "all" ? Object.keys(STATUS).reduce((s, x) => s + (c[x] || 0), 0) : c[k] || 0;
      return `<button type="button" data-sv-status="${k}" class="${k === S.status ? "active" : ""} ${k === "late" ? "sv-chip-late" : ""}"
        aria-pressed="${k === S.status}">${label} <span>${n}</span></button>`;
    })
    .join("");
}

function renderRepairs() {
  const tb = $("sv-repairs");
  if (!S.repairs.length) {
    const searching = !!S.q;
    tb.innerHTML = `<tr><td colspan="7"><div class="sv-empty"><i class="fa-solid ${searching ? "fa-magnifying-glass" : "fa-laptop-medical"}"></i>
      <b>${searching ? "Không tìm thấy phiếu phù hợp" : S.status === "open" ? "Không có máy nào đang ở tiệm" : "Không có phiếu nào"}</b>
      ${!searching && S.status === "open" ? `<span>Khách gửi máy sửa thì bấm "Nhận máy sửa" để lập phiếu, in biên nhận.</span>` : ""}</div></td></tr>`;
    return;
  }
  const t0 = today();
  tb.innerHTML = S.repairs
    .map((t) => {
      const late = lateDays(t);
      const dueToday = !late && isOpen(t) && t.status !== "DONE" && t.promised_at === t0;
      const promise = t.promised_at
        ? `${fmtDay(t.promised_at)}${late ? `<small class="sv-late">quá hẹn ${late} ngày</small>` : dueToday ? `<small class="sv-due">hẹn hôm nay</small>` : ""}`
        : `<span class="sv-dim">—</span>`;
      const amount = t.invoice_id
        ? `<b>${money(t.invoice_total)}</b><small>HĐ #${t.invoice_id}</small>`
        : t.estimate
          ? `${money(t.estimate)}<small>báo giá</small>`
          : `<span class="sv-dim">—</span>`;
      return `<tr class="sv-row${late ? " is-late" : ""}${isOpen(t) ? "" : " is-closed"}" data-sv-repair="${t.id}" tabindex="0" title="Mở phiếu ${e(t.code)}">
        <td><b class="sv-code">${e(t.code)}</b></td>
        <td class="sv-c-cus"><b>${e(t.customer_name)}</b>${t.customer_phone ? `<small>${e(t.customer_phone)}</small>` : ""}</td>
        <td class="sv-c-dev"><b>${e(t.device)}</b><small title="${e(t.issue)}">${e(t.issue)}</small></td>
        <td class="sv-nowrap">${fmtTime(t.received_at)}</td>
        <td class="sv-nowrap">${promise}</td>
        <td>${badge(t.status)}</td>
        <td class="num sv-nowrap">${amount}</td>
      </tr>`;
    })
    .join("");
}

// ---------------- Hộp thoại phiếu sửa ----------------
const RF = ["customer_name", "customer_phone", "device", "device_serial", "accessories", "condition_note", "issue", "estimate", "promised_at", "technician", "work_note"];
const repairForm = () => $("sv-repair-modal").querySelector("form");

function readRepairForm() {
  const f = repairForm();
  const v = {};
  for (const k of RF) v[k] = k === "estimate" ? parseMoney(f.elements[k].value) : f.elements[k].value.trim();
  return v;
}

function fillRepairForm(t) {
  const f = repairForm();
  for (const k of RF) {
    const val = t?.[k];
    f.elements[k].value = k === "estimate" ? (Number(val) ? fmtMoney(val) : "") : val || "";
    f.elements[k].classList.remove("invalid");
  }
}

async function loadCustomerList() {
  if (S.customers) return;
  try {
    const list = await fetchCustomers();
    S.customers = (Array.isArray(list) ? list : []).filter((c) => c.customer_code !== "KH-LE" && c.phone);
    $("sv-cus-list").innerHTML = S.customers
      .slice(0, 2000)
      .map((c) => `<option value="${e(c.phone)}">${e(c.name || "")}</option>`)
      .join("");
  } catch {
    S.customers = [];
  }
}

function stateHtml(t) {
  const bits = [`Nhận lúc <b>${fmtTime(t.received_at)}</b>`];
  if (t.done_at) bits.push(`sửa xong <b>${fmtTime(t.done_at)}</b>`);
  if (t.returned_at) bits.push(`${t.status === "CANCELLED" ? "hủy" : "trả máy"} <b>${fmtTime(t.returned_at)}</b>`);
  const late = lateDays(t);
  let extra = "";
  if (t.invoice_id)
    extra = `<div class="sv-state-paid"><i class="fa-solid fa-receipt"></i> Đã tính tiền ở hóa đơn <b>#${t.invoice_id}</b>: <b>${money(t.invoice_total)}</b></div>`;
  else if (t.status === "RETURNED") extra = `<div class="sv-state-free"><i class="fa-solid fa-hand-holding"></i> Đã trả máy, không thu tiền.</div>`;
  else if (late) extra = `<div class="sv-state-late"><i class="fa-solid fa-triangle-exclamation"></i> Quá hẹn trả ${late} ngày (hẹn ${fmtDay(t.promised_at)}).</div>`;
  return `<div class="sv-state-line">${bits.join(" · ")}</div>${extra}`;
}

function stepsHtml(t) {
  const cur = STEPS.indexOf(t.status);
  return (
    STEPS.map(
      (k, i) => `<button type="button" data-sv-step="${k}" class="${i === cur ? "on" : i < cur ? "past" : ""}" aria-pressed="${i === cur}">
        <span>${i < cur ? `<i class="fa-solid fa-check"></i>` : i + 1}</span>${e(STATUS[k].label)}</button>`,
    ).join(`<i class="fa-solid fa-chevron-right sv-step-sep" aria-hidden="true"></i>`) +
    `<small class="sv-steps-hint">Bấm để đổi trạng thái (lưu luôn)</small>`
  );
}

function footHtml(t) {
  const btn = (attr, cls, icon, label, extra = "") =>
    `<button type="button" class="qp-btn ${cls}" ${attr} ${extra}><i class="fa-solid ${icon}"></i> ${label}</button>`;
  if (!t)
    return (
      btn("data-sv-close", "qp-btn-ghost", "fa-xmark", "Hủy") +
      btn("data-sv-act=\"save\"", "qp-btn-soft", "fa-floppy-disk", "Lưu phiếu") +
      btn("data-sv-act=\"save-print\"", "qp-btn-primary sv-btn-teal", "fa-print", "Lưu &amp; in biên nhận")
    );
  if (isOpen(t))
    return (
      `<div class="sv-foot-left">` +
      btn("data-sv-act=\"delete\"", "qp-btn-ghost sv-del", "fa-trash-can", "Xóa", `title="Xóa phiếu (nhận nhầm)"`) +
      btn("data-sv-act=\"return-free\"", "qp-btn-ghost", "fa-hand-holding", "Trả máy không thu tiền", `title="Bảo hành, không sửa được, khách không sửa nữa..."`) +
      `</div>` +
      btn("data-sv-act=\"print\"", "qp-btn-ghost", "fa-print", "In biên nhận") +
      btn("data-sv-act=\"save\"", "qp-btn-soft", "fa-floppy-disk", "Lưu") +
      btn("data-sv-act=\"checkout\"", "qp-btn-primary sv-btn-teal", "fa-cash-register", "Tính tiền &amp; trả máy", `title="Mở Bán hàng với sẵn khách của phiếu, chọn dịch vụ / linh kiện rồi thanh toán"`)
    );
  return (
    `<div class="sv-foot-left">` +
    (t.invoice_id ? "" : btn("data-sv-act=\"reopen\"", "qp-btn-ghost", "fa-rotate-left", "Mở lại phiếu", `title="Trả nhầm: chuyển về Sửa xong, chờ trả"`)) +
    `</div>` +
    btn("data-sv-act=\"print\"", "qp-btn-ghost", "fa-print", "In biên nhận") +
    btn("data-sv-act=\"save\"", "qp-btn-soft", "fa-floppy-disk", "Lưu") +
    btn("data-sv-close", "qp-btn-primary", "fa-check", "Đóng")
  );
}

// ---- Ảnh máy: phiếu đã lưu thì tải lên ngay; phiếu mới thì giữ tạm, tải lên sau khi lưu phiếu ----
function renderPhotos() {
  const m = S.modal;
  if (!m || m.kind !== "repair") return;
  const saved = (m.ticket?.images || []).map(
    (n) => `<div class="sv-photo"><img src="${e(api.repairImageSrc(n))}" data-sv-photo="${e(n)}" alt="Ảnh máy" loading="lazy" />
      <button type="button" class="sv-photo-x" data-sv-photo-del="${e(n)}" title="Xóa ảnh" aria-label="Xóa ảnh">&times;</button></div>`,
  );
  const pend = m.pending.map(
    (p, i) => `<div class="sv-photo pend"><img src="${e(p.url)}" alt="Ảnh chờ tải lên" />
      <button type="button" class="sv-photo-x" data-sv-photo-drop="${i}" title="Bỏ ảnh" aria-label="Bỏ ảnh">&times;</button></div>`,
  );
  $("sv-rm-photos").innerHTML =
    saved.join("") + pend.join("") +
    `<button type="button" class="sv-photo-add" id="sv-rm-addphoto"${m.uploading ? " disabled" : ""}><i class="fa-solid fa-camera"></i>${m.uploading ? "Đang tải..." : "Thêm ảnh"}</button>`;
}

async function addPhotos(files) {
  const m = S.modal;
  const list = [...files].filter((f) => /^image\//.test(f.type));
  if (!m || m.kind !== "repair" || !list.length) return;
  if (!m.ticket) {
    for (const file of list) m.pending.push({ file, url: URL.createObjectURL(file) });
    return renderPhotos();
  }
  m.uploading = true;
  renderPhotos();
  const errs = [];
  for (const file of list) {
    try {
      const r = await api.uploadRepairImage(m.ticket.id, file);
      m.ticket.images = r.images;
    } catch (err) {
      errs.push(err.message);
    }
  }
  m.uploading = false;
  if (S.modal === m) {
    renderPhotos();
    if (errs.length) $("sv-rm-err").textContent = errs[0];
  }
}

/** Phiếu vừa tạo xong: tải các ảnh đã chọn lúc nhận máy */
async function flushPending(m, ticket) {
  let failed = 0;
  for (const p of m.pending) {
    try {
      ticket.images = (await api.uploadRepairImage(ticket.id, p.file)).images;
    } catch {
      failed++;
    }
    URL.revokeObjectURL(p.url);
  }
  m.pending = [];
  if (failed) showCustomAlert(`Có ${failed} ảnh chưa tải lên được, mở phiếu để thêm lại.`, "warning");
}

async function removePhoto(name) {
  const m = S.modal;
  if (!m?.ticket) return;
  const ok = await showConfirm({ title: "Xóa ảnh này?", message: "Ảnh sẽ bị xóa khỏi phiếu, không khôi phục được.", confirmText: "Xóa ảnh", type: "danger" });
  if (!ok || S.modal !== m) return;
  try {
    m.ticket.images = (await api.deleteRepairImage(m.ticket.id, name)).images;
    renderPhotos();
  } catch (err) {
    $("sv-rm-err").textContent = err.message;
  }
}

function showLightbox(src) {
  const box = document.createElement("div");
  box.className = "sv-lightbox";
  box.innerHTML = `<img src="${e(src)}" alt="" />`;
  const close = () => {
    box.remove();
    document.removeEventListener("keydown", onKey, true);
  };
  const onKey = (ev) => {
    if (ev.key !== "Escape") return;
    ev.stopPropagation();
    close();
  };
  box.addEventListener("click", close);
  document.addEventListener("keydown", onKey, true);
  document.body.appendChild(box);
}

function renderRepairModal(t) {
  const el = $("sv-repair-modal");
  el.querySelector("#sv-rm-title span").textContent = t ? `Phiếu sửa ${t.code}` : "Nhận máy sửa";
  $("sv-rm-badge").innerHTML = t ? badge(t.status) : "";
  $("sv-rm-state").hidden = !t;
  $("sv-rm-state").innerHTML = t ? stateHtml(t) : "";
  $("sv-rm-work").hidden = !t;
  $("sv-rm-steps").hidden = !t || !isOpen(t);
  $("sv-rm-steps").innerHTML = t && isOpen(t) ? stepsHtml(t) : "";
  $("sv-rm-quick").hidden = !!t;
  $("sv-rm-foot").innerHTML = footHtml(t);
  $("sv-rm-err").textContent = "";
}

async function openRepair(id = null) {
  let t = null;
  if (id) {
    try {
      t = await api.fetchRepair(id);
    } catch (err) {
      showCustomAlert(err.message, "error");
      if (err.status === 404) loadRepairs();
      return;
    }
  }
  const el = $("sv-repair-modal");
  fillRepairForm(t);
  renderRepairModal(t);
  let snap = JSON.stringify(readRepairForm());
  S.modal?.stopEdit?.();
  S.modal = {
    el,
    kind: "repair",
    ticket: t,
    pending: [],
    uploading: false,
    dirty: () => JSON.stringify(readRepairForm()) !== snap,
    resetDirty: () => (snap = JSON.stringify(readRepairForm())),
  };
  renderPhotos();
  showModal(el);
  if (t) S.modal.stopEdit = watchEditing("repairs", t.id, t.code); // máy khác đang mở cùng phiếu -> nhắc
  if (!t) {
    loadCustomerList();
    setTimeout(() => repairForm().elements.customer_name.focus(), 40);
  }
}

function validateRepair(v) {
  const f = repairForm();
  const need = [
    ["customer_name", "Nhập tên khách"],
    ["device", "Nhập máy / thiết bị nhận"],
    ["issue", "Nhập lỗi khách báo / yêu cầu"],
  ];
  for (const [k, msg] of need) {
    if (!v[k]) {
      f.elements[k].classList.add("invalid");
      f.elements[k].focus();
      $("sv-rm-err").textContent = msg;
      return false;
    }
  }
  return true;
}

let saving = false;
/** Lưu phiếu (tạo mới hoặc sửa). extra = { status } khi đổi trạng thái. Trả về phiếu đã lưu hoặc null */
async function saveRepair(extra = {}) {
  if (saving || !S.modal || S.modal.kind !== "repair") return null;
  const v = readRepairForm();
  if (!validateRepair(v)) return null;
  const t = S.modal.ticket;
  saving = true;
  const box = $("sv-repair-modal");
  box.querySelectorAll(".sv-modal-foot button, [data-sv-step]").forEach((b) => (b.disabled = true));
  try {
    const r = t ? await api.updateRepair(t.id, { ...v, ...extra }) : await api.createRepair(v);
    const saved = r.ticket;
    if (!t && S.modal.pending.length) await flushPending(S.modal, saved);
    if (S.modal?.kind === "repair") {
      S.modal.ticket = saved;
      fillRepairForm(saved);
      renderRepairModal(saved);
      renderPhotos();
      S.modal.resetDirty();
    }
    loadRepairs();
    return saved;
  } catch (err) {
    $("sv-rm-err").textContent = err.message;
    box.querySelectorAll(".sv-modal-foot button, [data-sv-step]").forEach((b) => (b.disabled = false));
    return null;
  } finally {
    saving = false;
  }
}

async function repairAction(act) {
  const t = S.modal?.ticket;
  if (act === "save" || act === "save-print") {
    const saved = await saveRepair();
    if (!saved) return;
    if (!t) {
      showCustomAlert(`Đã nhận máy, phiếu ${saved.code}.`, "success");
      if (act === "save-print") printReceipt(saved);
      closeModal(true);
    } else showCustomAlert("Đã lưu phiếu.", "success");
  } else if (act === "print") {
    // In theo nội dung đang nhập (lưu trước nếu có sửa)
    const saved = S.modal.dirty() ? await saveRepair() : t;
    if (saved) printReceipt(saved);
  } else if (act === "checkout") {
    const saved = S.modal.dirty() ? await saveRepair() : t;
    if (!saved) return;
    closeModal(true);
    goCheckout(saved);
  } else if (act === "return-free") {
    const ok = await showConfirm({
      title: `Trả máy ${t.code} không thu tiền?`,
      message: "Dùng khi bảo hành, không sửa được hoặc khách không sửa nữa. Nếu có thu tiền thì bấm \"Tính tiền & trả máy\".",
      confirmText: "Trả máy",
      type: "warning",
    });
    if (ok && (await saveRepair({ status: "RETURNED" }))) {
      showCustomAlert(`Đã trả máy, phiếu ${t.code}.`, "success");
      closeModal(true);
    }
  } else if (act === "reopen") {
    if (await saveRepair({ status: "DONE" })) showCustomAlert(`Đã mở lại phiếu ${t.code}.`, "success");
  } else if (act === "delete") {
    const ok = await showConfirm({
      title: `Xóa phiếu ${t.code}?`,
      message: "Chỉ xóa khi nhận nhầm. Phiếu đã xóa không khôi phục được.",
      confirmText: "Xóa phiếu",
      type: "danger",
    });
    if (!ok) return;
    try {
      await api.deleteRepair(t.id);
      closeModal(true);
      showCustomAlert(`Đã xóa phiếu ${t.code}.`, "success");
      loadRepairs();
    } catch (err) {
      $("sv-rm-err").textContent = err.message;
    }
  }
}

/** Sang Bán hàng tính tiền cho phiếu (js/pos.js nghe "posStartRepair") */
function goCheckout(t) {
  document.querySelector('.sidebar .menu-item[data-target="page-pos"]')?.click();
  window.dispatchEvent(new CustomEvent("posStartRepair", { detail: t }));
}

// ---------------- In biên nhận (A5) ----------------
async function printReceipt(t) {
  let st = {};
  try {
    const s = await getSettings();
    if (s && !s.error) st = s;
  } catch {}
  const row = (label, val) => `<tr><td class="l">${label}</td><td>${val ? e(val) : "&nbsp;"}</td></tr>`;
  const html = `
    <div class="hd">
      <img src="${new URL("./assets/logo.png", location.href).href}" onerror="this.remove()" />
      <div>
        <b class="shop">${e(st.name || "MÁY TÍNH QUỐC VƯỢNG")}</b>
        ${st.slogan ? `<div class="slogan">${e(st.slogan)}</div>` : ""}
        ${st.address ? `<div>Đ/c: ${e(st.address)}</div>` : ""}
        ${st.phoneSales ? `<div>ĐT: ${e(st.phoneSales)}</div>` : ""}
      </div>
    </div>
    <h2>BIÊN NHẬN MÁY SỬA CHỮA</h2>
    <div class="sub">Số phiếu: <b>${e(t.code)}</b> &nbsp;·&nbsp; Nhận lúc: ${fmtTime(t.received_at)}</div>
    <table>
      ${row("Khách hàng", t.customer_name)}
      ${row("Điện thoại", t.customer_phone)}
      ${row("Máy / thiết bị", t.device)}
      ${row("Serial / Service tag", t.device_serial)}
      ${row("Phụ kiện kèm theo", t.accessories)}
      ${row("Tình trạng lúc nhận", t.condition_note)}
      ${row("Lỗi khách báo / yêu cầu", t.issue)}
      ${row("Báo giá dự kiến", t.estimate ? money(t.estimate) : "")}
      ${row("Ngày hẹn trả", fmtDay(t.promised_at))}
      ${t.technician ? row("Kỹ thuật", t.technician) : ""}
    </table>
    <div class="rules">
      <b>Lưu ý:</b>
      <div>- Quý khách vui lòng mang theo biên nhận này khi đến nhận lại máy.</div>
      <div>- Cửa hàng không chịu trách nhiệm dữ liệu trong máy, vui lòng sao lưu trước khi gửi.</div>
      <div>- Sau 30 ngày kể từ ngày hẹn trả, nếu không đến nhận cửa hàng không chịu trách nhiệm.</div>
    </div>
    <div class="sign">
      <div>Khách hàng<small>(Ký, ghi rõ họ tên)</small></div>
      <div>Nhân viên nhận máy<small>(Ký, ghi rõ họ tên)</small></div>
    </div>
    ${st.footer_note ? `<div class="thanks">${e(st.footer_note)}</div>` : ""}`;
  printHtml(`Biên nhận ${t.code}`, html, {
    css: `
      .hd { display:flex; gap:12px; align-items:center; border-bottom:2px solid #111; padding-bottom:8px; }
      .hd img { width:56px; height:56px; object-fit:contain; }
      .shop { font-size:16px; text-transform:uppercase; }
      .slogan { font-style:italic; font-weight:bold; }
      h2 { text-align:center; margin:14px 0 2px; font-size:19px; letter-spacing:1px; }
      .sub { text-align:center; font-size:12px; margin-bottom:12px; }
      table { width:100%; border-collapse:collapse; font-size:13px; }
      td { border:1px solid #999; padding:6px 8px; vertical-align:top; white-space:pre-line; }
      td.l { width:32%; font-weight:bold; background:#f3f3f3; white-space:normal; }
      .rules { font-size:11px; margin-top:10px; line-height:1.5; }
      .sign { display:flex; justify-content:space-around; text-align:center; font-weight:bold; margin-top:16px; height:90px; }
      .sign small { display:block; font-weight:normal; font-style:italic; font-size:11px; }
      .thanks { text-align:center; font-style:italic; font-weight:bold; margin-top:4px; }`,
  });
}

// ================= DANH SÁCH DỊCH VỤ =================
let svcSeq = 0;
async function loadServiceList() {
  const tb = $("sv-services");
  const seq = ++svcSeq;
  if (!S.servicesLoaded) tb.innerHTML = loadingRow(8);
  try {
    const list = await api.fetchServices(true); // lấy cả dịch vụ ngừng làm, lọc ở đây
    if (seq !== svcSeq) return;
    S.services = list || [];
    S.servicesLoaded = true;
    renderServices();
  } catch (err) {
    if (seq !== svcSeq) return;
    tb.innerHTML = errorRow(8, err.message, "services");
  }
}

function suggestChips(attr) {
  const have = new Set(S.services.map((s) => fold(s.name)));
  return SERVICE_SUGGEST.filter((n) => !have.has(fold(n)))
    .map((n) => `<button type="button" ${attr}="${e(n)}"><i class="fa-solid fa-plus"></i> ${e(n)}</button>`)
    .join("");
}

function renderServices() {
  const active = S.services.filter((s) => s.active).length;
  $("sv-tab-svc").textContent = S.servicesLoaded ? active : "";
  const off = S.services.length - active;
  const allBox = $("sv-svc-all");
  allBox.closest("label").hidden = !off && !S.svcAll;
  const words = fold(S.svcQ).split(/\s+/).filter(Boolean);
  const list = S.services.filter(
    (s) => (S.svcAll || s.active) && (!words.length || words.every((w) => fold(`${s.name} ${s.code} ${s.note}`).includes(w))),
  );
  const tb = $("sv-services");
  if (!S.services.length) {
    tb.innerHTML = `<tr><td colspan="8"><div class="sv-empty"><i class="fa-solid fa-list-check"></i>
      <b>Chưa có dịch vụ nào</b><span>Thêm các dịch vụ hay làm để bán nhanh ở Bán hàng. Bấm gợi ý để thêm (giá tự nhập):</span>
      <div class="sv-chips sv-quick sv-suggest">${suggestChips("data-sv-suggest")}</div></div></td></tr>`;
    return;
  }
  if (!list.length) {
    tb.innerHTML = `<tr><td colspan="8"><div class="sv-empty"><i class="fa-solid fa-magnifying-glass"></i><b>Không có dịch vụ phù hợp</b></div></td></tr>`;
    return;
  }
  tb.innerHTML = list
    .map(
      (s) => `<tr class="sv-row${s.active ? "" : " is-off"}" data-sv-service="${s.id}" tabindex="0" title="Sửa dịch vụ">
        <td><span class="sv-code">${e(s.code)}</span></td>
        <td class="sv-c-name"><b>${e(s.name)}</b>${s.active ? "" : ` <span class="sv-off">Ngừng làm</span>`}${s.note ? `<small>${e(s.note)}</small>` : ""}</td>
        <td class="num"><b>${fmtMoney(s.retail_price)}</b></td>
        <td class="num">${s.dealer_price ? fmtMoney(s.dealer_price) : `<span class="sv-dim">= giá lẻ</span>`}</td>
        <td class="num">${s.cost_price ? fmtMoney(s.cost_price) : `<span class="sv-dim">—</span>`}</td>
        <td>${s.warranty ? e(s.warranty) : `<span class="sv-dim">—</span>`}</td>
        <td class="num sv-nowrap">${s.used ? `${fmtMoney(s.used)} lần<small>gần nhất ${fmtDay(s.last_used)}</small>` : `<span class="sv-dim">chưa làm</span>`}</td>
        <td class="sv-c-act"><span class="sv-icon" aria-hidden="true"><i class="fa-solid fa-pen"></i></span></td>
      </tr>`,
    )
    .join("");
}

// ---------------- Hộp thoại dịch vụ ----------------
const SF = ["name", "retail_price", "dealer_price", "cost_price", "warranty", "note"];
const MONEY_F = ["retail_price", "dealer_price", "cost_price"];
const serviceForm = () => $("sv-service-modal").querySelector("form");

function readServiceForm() {
  const f = serviceForm();
  const v = {};
  for (const k of SF) v[k] = MONEY_F.includes(k) ? parseMoney(f.elements[k].value) : f.elements[k].value.trim();
  v.active = f.elements.active.checked;
  return v;
}

function openService(s = null, presetName = "") {
  const el = $("sv-service-modal");
  const f = serviceForm();
  for (const k of SF) {
    const val = s?.[k];
    f.elements[k].value = MONEY_F.includes(k) ? (Number(val) ? fmtMoney(val) : "") : val || "";
    f.elements[k].classList.remove("invalid");
  }
  if (!s && presetName) f.elements.name.value = presetName;
  f.elements.active.checked = s ? !!s.active : true;
  el.querySelector("#sv-sm-title span").textContent = s ? `Sửa dịch vụ ${s.code}` : "Thêm dịch vụ";
  $("sv-sm-delete").hidden = !s;
  $("sv-sm-err").textContent = "";
  const quick = $("sv-sm-quick");
  quick.innerHTML = s ? "" : suggestChips("data-sv-name");
  quick.hidden = !quick.innerHTML;
  let snap = JSON.stringify(readServiceForm());
  S.modal?.stopEdit?.();
  S.modal = { el, kind: "service", service: s, dirty: () => JSON.stringify(readServiceForm()) !== snap, resetDirty: () => (snap = JSON.stringify(readServiceForm())) };
  showModal(el);
  if (s) S.modal.stopEdit = watchEditing("services", s.id, s.code);
  setTimeout(() => (presetName ? f.elements.retail_price : f.elements.name).focus(), 40);
}

async function saveService(ev) {
  ev.preventDefault();
  if (saving || S.modal?.kind !== "service") return;
  const v = readServiceForm();
  const f = serviceForm();
  if (!v.name) {
    f.elements.name.classList.add("invalid");
    f.elements.name.focus();
    $("sv-sm-err").textContent = "Nhập tên dịch vụ";
    return;
  }
  const s = S.modal.service;
  saving = true;
  $("sv-sm-save").disabled = true;
  try {
    await (s ? api.updateService(s.id, v) : api.createService(v));
    closeModal(true);
    showCustomAlert(s ? "Đã lưu dịch vụ." : `Đã thêm dịch vụ "${v.name}".`, "success");
    window.dispatchEvent(new Event("refreshPosServices")); // quầy Bán hàng trên máy này
    loadServiceList();
  } catch (err) {
    $("sv-sm-err").textContent = err.message;
  } finally {
    saving = false;
    $("sv-sm-save").disabled = false;
  }
}

async function deleteService() {
  const s = S.modal?.service;
  if (!s) return;
  const ok = await showConfirm({
    title: `Xóa dịch vụ "${s.name}"?`,
    message: `Hóa đơn cũ vẫn giữ tên và giá đã bán.${s.used ? ` Dịch vụ này đã làm ${s.used} lần: nếu chỉ tạm không làm, bỏ tick "Đang làm" thay vì xóa để báo cáo gộp đúng.` : ""}`,
    confirmText: "Xóa",
    type: "danger",
  });
  if (!ok) return;
  try {
    await api.deleteService(s.id);
    closeModal(true);
    showCustomAlert("Đã xóa dịch vụ.", "success");
    window.dispatchEvent(new Event("refreshPosServices"));
    loadServiceList();
  } catch (err) {
    $("sv-sm-err").textContent = err.message;
  }
}

// ================= DOANH THU DỊCH VỤ =================
function presetRange(p) {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth();
  if (p === "today") return [ymd(d), ymd(d)];
  if (p === "7d") return [ymd(new Date(y, m, d.getDate() - 6)), ymd(d)];
  if (p === "lastmonth") return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
  if (p === "year") return [ymd(new Date(y, 0, 1)), ymd(d)];
  return [ymd(new Date(y, m, 1)), ymd(d)]; // tháng này
}

function setPreset(p, { load = true } = {}) {
  S.preset = p;
  const [from, to] = presetRange(p);
  $("sv-rp-from").value = from;
  $("sv-rp-to").value = to;
  markPreset();
  if (load) loadReport();
}

function markPreset() {
  document.querySelectorAll("#sv-rp-presets [data-sv-preset]").forEach((b) => {
    b.classList.toggle("active", b.dataset.svPreset === S.preset);
    b.setAttribute("aria-pressed", b.dataset.svPreset === S.preset ? "true" : "false");
  });
}

let reportSeq = 0;
async function loadReport() {
  if (S.preset) {
    // Qua ngày mới thì "Hôm nay", "Tháng này"... tự dời theo
    const [from, to] = presetRange(S.preset);
    $("sv-rp-from").value = from;
    $("sv-rp-to").value = to;
  }
  const from = $("sv-rp-from").value;
  const to = $("sv-rp-to").value;
  const tiles = $("sv-rp-tiles");
  if (!from || !to || from > to) {
    tiles.innerHTML = `<div class="sv-empty is-error sv-span"><i class="fa-solid fa-calendar-xmark"></i><b>Chọn khoảng ngày hợp lệ (từ ngày ≤ đến ngày)</b></div>`;
    return;
  }
  const seq = ++reportSeq;
  tiles.classList.add("is-loading");
  try {
    const r = await api.fetchServiceReport(from, to);
    if (seq !== reportSeq) return;
    renderReport(r);
  } catch (err) {
    if (seq !== reportSeq) return;
    tiles.innerHTML = `<div class="sv-empty is-error sv-span"><i class="fa-solid fa-plug-circle-xmark"></i><b>${e(err.message)}</b>
      <button type="button" class="qp-btn qp-btn-ghost qp-btn-sm" data-sv-retry="report">Thử lại</button></div>`;
    $("sv-rp-by").innerHTML = "";
    $("sv-rp-recent").innerHTML = "";
  } finally {
    if (seq === reportSeq) tiles.classList.remove("is-loading");
  }
}

function renderReport(r) {
  const s = r.summary;
  const pct = s.all_revenue > 0 ? (s.revenue * 100) / s.all_revenue : 0;
  const pctText = pct ? `${pct < 10 ? pct.toFixed(1).replace(".", ",") : Math.round(pct)}%` : "0%";
  const tile = (cls, icon, label, value, sub) =>
    `<div class="sv-tile ${cls}"><i class="fa-solid ${icon}"></i><div><small>${label}</small><b>${value}</b><em>${sub}</em></div></div>`;
  $("sv-rp-tiles").innerHTML =
    tile("teal", "fa-sack-dollar", "Doanh thu dịch vụ", money(s.revenue), `${pctText} tổng doanh thu (${money(s.all_revenue)})`) +
    tile("indigo", "fa-screwdriver-wrench", "Lượt làm dịch vụ", fmtMoney(s.qty), `trên ${fmtMoney(s.invoices)} hóa đơn`) +
    tile("green", "fa-chart-line", "Lãi dịch vụ", money(s.profit), s.cost ? `đã trừ chi phí ${money(s.cost)}` : "chưa nhập chi phí nào") +
    tile("blue", "fa-laptop-medical", "Máy sửa", `nhận ${fmtMoney(s.repairs_received)} · trả ${fmtMoney(s.repairs_returned)}`,
      S.counts ? `đang ở tiệm: ${fmtMoney(S.counts.open)} máy` : "trong khoảng ngày này");

  const by = r.by_service || [];
  $("sv-rp-by-n").textContent = by.length ? `${by.length} dịch vụ` : "";
  const max = Math.max(...by.map((x) => x.revenue), 0);
  $("sv-rp-by").innerHTML = by.length
    ? by
        .map((x) => {
          const share = s.revenue > 0 ? Math.round((x.revenue * 100) / s.revenue) : 0;
          return `<tr>
            <td class="sv-c-name"><b>${e(x.name)}</b>${x.custom ? ` <span class="sv-tag">tự nhập</span>` : ` <span class="sv-code sv-code-sm">${e(x.code)}</span>`}</td>
            <td class="num">${fmtMoney(x.qty)}</td>
            <td class="num"><b>${fmtMoney(x.revenue)}</b></td>
            <td class="num${x.profit < 0 ? " sv-neg" : ""}">${fmtMoney(x.profit)}</td>
            <td class="sv-c-bar" title="${share}% doanh thu dịch vụ"><span class="sv-bar-track"><span style="width:${max ? Math.max((x.revenue * 100) / max, x.revenue ? 2 : 0) : 0}%"></span></span></td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="5"><div class="sv-empty"><i class="fa-solid fa-chart-column"></i><b>Chưa bán dịch vụ nào trong khoảng này</b>
        <span>Bán dịch vụ ở Bán hàng → chip "Dịch vụ".</span></div></td></tr>`;

  const rec = r.recent || [];
  $("sv-rp-recent-n").textContent = rec.length ? `${rec.length}${rec.length >= 200 ? "+ (200 dòng mới nhất)" : " dòng"}` : "";
  $("sv-rp-recent").innerHTML = rec.length
    ? rec
        .map((x) => {
          const when = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})$/.exec(x.created || "");
          return `<tr>
            <td class="sv-nowrap">${when ? `${when[4]} ${when[3]}/${when[2]}` : e(x.created)}</td>
            <td class="sv-nowrap">#${x.invoice_id}</td>
            <td>${e(x.customer)}</td>
            <td>${e(x.name)}${x.code === CUSTOM_CODE ? ` <span class="sv-tag">tự nhập</span>` : ""}${x.qty > 1 ? ` <span class="sv-dim">× ${x.qty}</span>` : ""}</td>
            <td class="num"><b>${fmtMoney(x.amount)}</b></td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="5"><div class="sv-empty"><i class="fa-solid fa-receipt"></i><b>Không có</b></div></td></tr>`;
}

// ================= HỘP THOẠI CHUNG =================
function showModal(el) {
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add("show"));
}

async function closeModal(force = false) {
  const m = S.modal;
  if (!m) return;
  if (!force && m.dirty?.()) {
    const ok = await showConfirm({
      title: "Bỏ thay đổi chưa lưu?",
      message: "Những gì vừa nhập sẽ mất.",
      confirmText: "Bỏ thay đổi",
      cancelText: "Ở lại",
      type: "warning",
    });
    if (!ok || S.modal !== m) return;
  }
  S.modal = null;
  m.stopEdit?.();
  m.pending?.forEach((p) => URL.revokeObjectURL(p.url));
  m.el.classList.remove("show");
  setTimeout(() => {
    if (S.modal?.el !== m.el) m.el.hidden = true;
  }, 160);
}

// ================= ĐỒNG BỘ GIỮA CÁC MÁY =================
let remoteRepairTimer = null;
function onRepairsChanged(p) {
  if (!S.ready || p?.client === CLIENT_ID) return;
  clearTimeout(remoteRepairTimer);
  remoteRepairTimer = setTimeout(() => pageActive() && loadRepairs(), 400); // mở trang lúc nào thì nạp lúc đó
}
let remoteSvcTimer = null;
function onServicesChanged() {
  window.dispatchEvent(new Event("refreshPosServices")); // quầy Bán hàng luôn cần giá dịch vụ mới
  if (!S.ready) return;
  clearTimeout(remoteSvcTimer);
  remoteSvcTimer = setTimeout(() => pageActive() && loadServiceList(), 400);
}

// ================= GẮN SỰ KIỆN =================
function bind() {
  const page = $("page-services");

  page.querySelector(".sv-tabs").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-sv-tab]");
    if (b && b.dataset.svTab !== S.tab) showTab(b.dataset.svTab);
  });
  page.addEventListener("click", (ev) => {
    const r = ev.target.closest("[data-sv-retry]");
    if (!r) return;
    const k = r.dataset.svRetry;
    if (k === "repairs") loadRepairs();
    else if (k === "services") loadServiceList();
    else loadReport();
  });

  // Phiếu sửa
  $("sv-new-repair").addEventListener("click", () => openRepair());
  $("sv-status-chips").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-sv-status]");
    if (!b || b.dataset.svStatus === S.status) return;
    S.status = b.dataset.svStatus;
    renderChips();
    loadRepairs();
  });
  let qTimer = null;
  $("sv-repair-q").addEventListener("input", (ev) => {
    S.q = ev.target.value.trim();
    $("sv-repair-q-clear").hidden = !ev.target.value;
    clearTimeout(qTimer);
    qTimer = setTimeout(loadRepairs, 250);
  });
  $("sv-repair-q-clear").addEventListener("click", () => {
    $("sv-repair-q").value = "";
    $("sv-repair-q").dispatchEvent(new Event("input"));
    $("sv-repair-q").focus();
  });
  const openRow = (ev) => {
    const tr = ev.target.closest("[data-sv-repair]");
    if (tr) openRepair(Number(tr.dataset.svRepair));
  };
  $("sv-repairs").addEventListener("click", openRow);
  $("sv-repairs").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      openRow(ev);
    }
  });

  const rm = $("sv-repair-modal");
  bindMoneyInput(repairForm().elements.estimate);
  rm.addEventListener("click", (ev) => {
    if (ev.target === rm || ev.target.closest("[data-sv-close]")) return closeModal();
    const act = ev.target.closest("[data-sv-act]");
    if (act) return repairAction(act.dataset.svAct);
    if (ev.target.closest("#sv-rm-addphoto")) return $("sv-rm-file").click();
    const del = ev.target.closest("[data-sv-photo-del]");
    if (del) return removePhoto(del.dataset.svPhotoDel);
    const drop = ev.target.closest("[data-sv-photo-drop]");
    if (drop) {
      const [p] = S.modal.pending.splice(Number(drop.dataset.svPhotoDrop), 1);
      if (p) URL.revokeObjectURL(p.url);
      return renderPhotos();
    }
    const ph = ev.target.closest("img[data-sv-photo], .sv-photo.pend img");
    if (ph) return showLightbox(ph.src);
    const step = ev.target.closest("[data-sv-step]");
    if (step && !step.classList.contains("on")) return saveRepair({ status: step.dataset.svStep });
    const q = ev.target.closest("[data-sv-issue]");
    if (q) {
      const box = repairForm().elements.issue;
      const cur = box.value.trim();
      box.value = cur ? `${cur.replace(/[,;.]\s*$/, "")}, ${q.dataset.svIssue.toLowerCase()}` : q.dataset.svIssue;
      box.classList.remove("invalid");
      box.focus();
    }
  });
  $("sv-rm-file").addEventListener("change", (ev) => {
    const files = [...ev.target.files];
    ev.target.value = "";
    addPhotos(files);
  });
  rm.addEventListener("submit", (ev) => {
    ev.preventDefault();
    repairAction("save");
  });
  rm.addEventListener("input", (ev) => {
    ev.target.classList?.remove("invalid");
    if (ev.target.name === "customer_phone" && S.customers) {
      // Đúng SĐT khách quen -> điền tên nếu chưa có
      const d = phoneDigits(ev.target.value);
      const c = d.length >= 8 && S.customers.find((x) => phoneDigits(x.phone) === d);
      const name = repairForm().elements.customer_name;
      if (c && !name.value.trim() && c.name) {
        name.value = c.name;
        name.classList.remove("invalid"); // vừa bấm Lưu khi trống -> bỏ đỏ + lời nhắc ô tên
        if ($("sv-rm-err").textContent === "Nhập tên khách") $("sv-rm-err").textContent = "";
      }
    }
  });
  $("sv-rm-quick").innerHTML = ISSUE_QUICK.map((s) => `<button type="button" data-sv-issue="${e(s)}"><i class="fa-solid fa-plus"></i> ${e(s)}</button>`).join("");

  // Dịch vụ
  $("sv-new-service").addEventListener("click", () => openService());
  $("sv-svc-all").addEventListener("change", (ev) => {
    S.svcAll = ev.target.checked;
    renderServices();
  });
  $("sv-svc-q").addEventListener("input", (ev) => {
    S.svcQ = ev.target.value;
    renderServices();
  });
  const openSvcRow = (ev) => {
    const sug = ev.target.closest("[data-sv-suggest]");
    if (sug) return openService(null, sug.dataset.svSuggest);
    const tr = ev.target.closest("[data-sv-service]");
    const s = tr && S.services.find((x) => x.id === Number(tr.dataset.svService));
    if (s) openService(s);
  };
  $("sv-services").addEventListener("click", openSvcRow);
  $("sv-services").addEventListener("keydown", (ev) => {
    if ((ev.key === "Enter" || ev.key === " ") && ev.target.closest("[data-sv-service]")) {
      ev.preventDefault();
      openSvcRow(ev);
    }
  });
  const sm = $("sv-service-modal");
  MONEY_F.forEach((k) => bindMoneyInput(serviceForm().elements[k]));
  sm.addEventListener("click", (ev) => {
    if (ev.target === sm || ev.target.closest("[data-sv-close]")) return closeModal();
    const n = ev.target.closest("[data-sv-name]");
    if (n) {
      const f = serviceForm();
      f.elements.name.value = n.dataset.svName;
      f.elements.name.classList.remove("invalid");
      f.elements.retail_price.focus();
    }
  });
  sm.addEventListener("input", (ev) => ev.target.classList?.remove("invalid"));
  sm.addEventListener("submit", saveService);
  $("sv-sm-delete").addEventListener("click", deleteService);

  // Báo cáo
  $("sv-rp-presets").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-sv-preset]");
    if (b) setPreset(b.dataset.svPreset);
  });
  ["sv-rp-from", "sv-rp-to"].forEach((id) =>
    $(id).addEventListener("change", () => {
      S.preset = null;
      markPreset();
      loadReport();
    }),
  );

  // Esc đóng hộp thoại (hộp xác nhận tự chặn Esc của nó)
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && S.modal && !ev.defaultPrevented) {
      ev.preventDefault();
      closeModal();
    }
  });

  // Bán hàng vừa tính tiền phiếu sửa / máy khác sửa phiếu, dịch vụ
  window.addEventListener("refreshRepairs", () => S.repairsLoaded && loadRepairs());
  onSocketEvents({ "repairs:changed": onRepairsChanged, "services:changed": onServicesChanged });
}
