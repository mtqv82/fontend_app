// App kỹ thuật trên điện thoại: danh sách phiếu bảo hành đang giữ máy -> mở phiếu ->
// đổi trạng thái, ghi chú kỹ thuật, quét serial, chụp / gửi ảnh. Tự cập nhật khi máy tính sửa phiếu.
import { fetchWarrantiesAPI, getWarrantyByIdAPI, updateTicketAPI, uploadImageAPI, subscribeWarrantyEvents } from "./api.js";
import { startScan, initScanner } from "./scanner.js";
import { addFiles, removePending, clearPending, getPending, shrinkImage } from "./images.js";
import { showToast, askConfirm, openViewer, closeViewer, viewerOpen, initViewer, contactBtns, handleContactClick, contactBar } from "./ui.js";
import { initSettings } from "./settings.js";
import { initPullToRefresh } from "./gestures.js";
import { initMobileAuth } from "./auth.js";
import { initRepair, isRepairTab, reloadRepairs } from "./repair.js";
import { escapeHtml } from "../utils/utils.js";
import { STATUS_LABEL, isOverdue, parseImageList, imageSrc } from "../warranty/warranty-core.js";

const $ = (id) => document.getElementById(id);
const RETURNED = "Đã trả khách";
const NEW = "Mới tiếp nhận";
const TONE = { [NEW]: "new", "Đang xử lý": "proc", "Đang sửa chữa": "proc", "Đang gửi hãng": "vendor", "Đã xong": "ready", [RETURNED]: "done" };
const tone = (s) => `tone-${TONE[s] || "new"}`;
const label = (s) => STATUS_LABEL[s] || s || NEW;
// Trạng thái kỹ thuật viên được chọn ("Đã trả khách" làm ở quầy trên máy tính)
const PICK = [NEW, "Đang xử lý", "Đang gửi hãng", "Đang sửa chữa", "Đã xong"];
const CHIP_LABEL = { [NEW]: "Mới nhận", "Đang gửi hãng": "Gửi hãng", "Đang sửa chữa": "Đang sửa", "Đã xong": "Xong – chờ trả" };
const FILTERS = [
  { key: "all", label: "Tất cả", test: () => true },
  { key: "overdue", label: "Quá hẹn", test: isOverdue, alert: true },
  ...[NEW, "Đang xử lý", "Đang sửa chữa", "Đang gửi hãng", "Đã xong"].map((s) => ({
    key: s,
    label: CHIP_LABEL[s] || s,
    tone: tone(s),
    test: (w) => (w.status || NEW) === s,
  })),
];
const FILTER_KEY = "qvm_filter";
const FIELDS = { product_name: "f-product", serial_number: "f-serial", issue_description: "f-issue", note: "f-note" };

let tickets = []; // phiếu chưa trả khách
let loadState = "loading"; // loading | ok | error
let loadError = "";
let loadSeq = 0;
let filter = sessionStorage.getItem(FILTER_KEY) || "all";
let query = "";
let listScroll = 0;

let current = null; // phiếu đang mở
let original = null; // giá trị trên máy chủ -> so với ô nhập để biết đã sửa gì
let selectedStatus = NEW;
let saving = false;

// ================== Ngày, số điện thoại, tìm kiếm ==================
const DAY = 86400000;
const validDate = (d) => !!d && !isNaN(new Date(d));
const time = (d) => (validDate(d) ? new Date(d).getTime() : 0);
const startOfDay = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
};
const daysFromToday = (d) => Math.round((startOfDay(d) - startOfDay(Date.now())) / DAY);
// Tự định dạng (toLocaleDateString "vi-VN" mỗi trình duyệt ra một kiểu: 23/11, 23-11…)
const p2 = (n) => String(n).padStart(2, "0");
const ddmm = (d) => {
  const x = new Date(d);
  return `${p2(x.getDate())}/${p2(x.getMonth() + 1)}`;
};
const ddmmyyyy = (d) => `${ddmm(d)}/${new Date(d).getFullYear()}`;
const hhmm = (d) => {
  const x = new Date(d);
  return `${p2(x.getHours())}:${p2(x.getMinutes())}`;
};
function ago(d) {
  const n = -daysFromToday(d);
  return n <= 0 ? "hôm nay" : n === 1 ? "hôm qua" : `${n} ngày trước`;
}
/** Hạn trả: chữ ngắn cho thẻ + chữ cho trang chi tiết */
function dueInfo(w) {
  if (!validDate(w.return_date)) return null;
  const n = daysFromToday(w.return_date);
  if (isOverdue(w)) return { cls: "late", card: `Quá hẹn ${-n} ngày`, detail: `Quá hẹn ${-n} ngày` };
  if (w.status === "Đã xong") return { cls: "", card: `Hẹn ${ddmm(w.return_date)}`, detail: "Đã xong, chờ khách lấy" };
  if (n === 0) return { cls: "soon", card: "Hẹn trả hôm nay", detail: "Hẹn trả hôm nay" };
  if (n === 1) return { cls: "soon", card: "Hẹn trả ngày mai", detail: "Còn 1 ngày" };
  return { cls: "", card: `Hẹn ${ddmm(w.return_date)}`, detail: n > 0 ? `Còn ${n} ngày` : "" };
}
function fmtPhone(p) {
  const d = String(p || "").replace(/\D/g, "");
  if (d.length === 10) return d.replace(/(\d{4})(\d{3})(\d{3})/, "$1 $2 $3");
  if (d.length === 11) return d.replace(/(\d{4})(\d{3})(\d{4})/, "$1 $2 $3");
  return String(p || "");
}
const norm = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d");
function matches(w, q) {
  if (!q.trim()) return true;
  const hay = norm([w.ticket_code, w.customer_name, w.customer_phone, w.product_name, w.serial_number, w.issue_description, w.note].join(" "));
  if (norm(q).split(/\s+/).filter(Boolean).every((t) => hay.includes(t))) return true;
  const digits = q.replace(/\D/g, ""); // gõ SĐT có dấu chấm / cách
  return digits.length >= 3 && String(w.customer_phone || "").replace(/\D/g, "").includes(digits);
}
const imageCount = (w) => parseImageList(w.image_urls).length;
function addImageName(w, name) {
  const list = parseImageList(w.image_urls);
  if (!name || list.includes(name)) return false;
  w.image_urls = [...list, name];
  return true;
}

// ================== DANH SÁCH ==================
const byQueue = (a, b) => isOverdue(b) - isOverdue(a) || time(a.receive_date) - time(b.receive_date);

function renderChips(base) {
  const chips = FILTERS.map((f) => ({ ...f, n: base.filter(f.test).length })).filter((f) => f.key === "all" || f.n > 0 || f.key === filter);
  $("chips").innerHTML = chips
    .map(
      (f) => `<button type="button" role="tab" aria-selected="${f.key === filter}" class="m-chip ${f.tone || ""}${f.alert ? " alert" : ""}${f.key === filter ? " active" : ""}" data-filter="${escapeHtml(f.key)}">
        ${f.key === "all" ? "" : '<span class="dot"></span>'}${escapeHtml(f.label)} <b>${f.n}</b></button>`,
    )
    .join("");
}

function cardHtml(w, flashCode) {
  const late = isOverdue(w);
  const due = dueInfo(w);
  const imgs = imageCount(w);
  const thumb = parseImageList(w.image_urls)[0];
  return `<a class="m-ticket ${tone(w.status)}${late ? " overdue" : ""}${w.ticket_code === flashCode ? " flash" : ""}${thumb ? " has-thumb" : ""}" href="#phieu-${Number(w.id)}" data-id="${Number(w.id)}">
    <div class="mt-head">
      <span class="mt-code">${escapeHtml(w.ticket_code)}</span>
      <span class="m-badge ${tone(w.status)}">${escapeHtml(label(w.status))}</span>
    </div>
    ${thumb ? `<img class="mt-thumb" src="${escapeHtml(imageSrc(thumb))}" loading="lazy" alt="" />` : ""}
    <div class="mt-product">${escapeHtml(w.product_name || "Chưa ghi tên máy")}</div>
    ${w.issue_description ? `<div class="mt-issue">${escapeHtml(w.issue_description)}</div>` : ""}
    <div class="mt-cus"><i class="fa-solid fa-user"></i><b>${escapeHtml(w.customer_name || "Khách lẻ")}</b>${
      w.customer_phone ? `<span>· ${escapeHtml(fmtPhone(w.customer_phone))}</span>` : ""
    }</div>
    <div class="mt-foot">
      ${validDate(w.receive_date) ? `<span><i class="fa-regular fa-calendar"></i> Nhận ${ddmm(w.receive_date)}</span>` : ""}
      ${
        due
          ? `<span class="${due.cls}"><i class="fa-${late ? "solid" : "regular"} fa-clock"></i> ${escapeHtml(due.card)}</span>`
          : `<span><i class="fa-regular fa-clock"></i> Chưa hẹn trả</span>`
      }
      ${imgs ? `<span class="imgs"><i class="fa-regular fa-image"></i> ${imgs}</span>` : ""}
      ${contactBtns(w.customer_phone)}
    </div>
  </a>`;
}

function emptyHtml(icon, title, text, btn) {
  return `<div class="m-empty${icon === "fa-wifi" ? " err" : ""}"><i class="fa-solid ${icon}"></i><b>${escapeHtml(title)}</b>${
    text ? `<p>${escapeHtml(text)}</p>` : ""
  }${btn ? `<button type="button" class="m-btn" data-act="${btn.act}">${escapeHtml(btn.label)}</button>` : ""}</div>`;
}

function setTabBadge() {
  const n = tickets.filter(isOverdue).length;
  const el = $("tab-n-warranty");
  el.hidden = !n;
  el.textContent = n;
}

function renderList(flashCode = null) {
  setTabBadge();
  const base = tickets.filter((w) => matches(w, query));
  renderChips(base);
  const list = $("list");
  if (!tickets.length && loadState === "loading") {
    list.innerHTML = '<div class="m-skel"></div>'.repeat(4);
    return;
  }
  if (!tickets.length && loadState === "error") {
    list.innerHTML = emptyHtml("fa-wifi", "Không kết nối được máy tính", loadError || "Kiểm tra điện thoại và máy tính cùng mạng WiFi.", {
      act: "reload",
      label: "Thử lại",
    });
    return;
  }
  const f = FILTERS.find((x) => x.key === filter) || FILTERS[0];
  const shown = base.filter(f.test).sort(byQueue);
  if (!shown.length) {
    if (!tickets.length) list.innerHTML = emptyHtml("fa-mug-hot", "Không có phiếu nào đang chờ", "Phiếu mới tạo trên máy tính sẽ tự hiện ở đây.");
    else if (query.trim()) list.innerHTML = emptyHtml("fa-magnifying-glass", `Không tìm thấy "${query.trim()}"`, "", { act: "clear-q", label: "Xóa tìm kiếm" });
    else list.innerHTML = emptyHtml("fa-inbox", "Không có phiếu ở mục này", "", { act: "all", label: "Xem tất cả" });
    return;
  }
  const note = query.trim() ? `<p class="m-list-note">Tìm thấy ${shown.length} phiếu</p>` : "";
  list.innerHTML = note + shown.map((w) => cardHtml(w, flashCode)).join("");
}

async function loadTickets() {
  const my = ++loadSeq;
  $("btn-reload").classList.add("spin");
  try {
    const data = await fetchWarrantiesAPI();
    if (my !== loadSeq) return;
    tickets = (Array.isArray(data) ? data : []).filter((w) => w.status !== RETURNED);
    loadState = "ok";
  } catch (e) {
    if (my !== loadSeq) return;
    loadError = e.message;
    if (tickets.length) showToast(`Không tải lại được: ${e.message}`, "err");
    else loadState = "error";
  } finally {
    if (my === loadSeq) {
      $("btn-reload").classList.remove("spin");
      renderList();
    }
  }
}

// ================== TỨC THỜI (Socket) ==================
let everOnline = false;
function setConnection(state) {
  const dot = $("live-dot");
  dot.className = `m-live ${state}`;
  dot.title = { on: "Đang nhận cập nhật tức thời từ máy tính", off: "Mất kết nối tức thời với máy tính", wait: "Đang kết nối…" }[state];
  if (state === "on") {
    $("net-banner").hidden = true;
    if (everOnline) loadTickets(); // nối lại -> tải lại để không sót thay đổi
    everOnline = true;
  } else if (state === "off" && everOnline) {
    $("net-banner").hidden = false;
  }
}

function onTicketEvent(t) {
  const i = tickets.findIndex((w) => w.ticket_code === t.ticket_code);
  let flash = null;
  if (t.status === RETURNED) {
    if (i >= 0) tickets.splice(i, 1);
  } else if (i >= 0) {
    tickets[i] = { ...tickets[i], ...t };
  } else {
    tickets.push(t);
    flash = t.ticket_code;
    if ($("view-detail").hidden) showToast(`Phiếu mới: ${t.ticket_code}`, "info");
  }
  renderList(flash);
  if (current && current.ticket_code === t.ticket_code && !saving) mergeRemote(t);
}

function onImageEvent({ ticket_code, fileName }) {
  const w = tickets.find((x) => x.ticket_code === ticket_code);
  if (w && addImageName(w, fileName)) renderList();
  if (current?.ticket_code === ticket_code && addImageName(current, fileName)) renderGallery();
}

// ================== XỬ LÝ PHIẾU ==================
function snapshotOf(w) {
  const v = {};
  for (const k of Object.keys(FIELDS)) v[k] = w[k] ?? "";
  v.status = w.status || NEW;
  return v;
}
function readForm() {
  const v = {};
  for (const [k, id] of Object.entries(FIELDS)) v[k] = $(id).value;
  v.status = selectedStatus;
  return v;
}
function fillForm(v) {
  for (const [k, id] of Object.entries(FIELDS)) $(id).value = v[k] ?? "";
  selectedStatus = v.status || NEW;
}
const formDirty = () => {
  if (!current || !original) return false;
  const v = readForm();
  return Object.keys(v).some((k) => v[k] !== original[k]);
};
const isDirty = () => formDirty() || getPending().length > 0;

function renderInfo() {
  const w = current;
  $("d-code").textContent = w.ticket_code || "…";
  const badge = $("d-badge");
  badge.className = `m-badge ${tone(w.status)}`;
  badge.textContent = w.status ? label(w.status) : "";
  const name = String(w.customer_name || "").trim() || "Khách lẻ";
  const phone = String(w.customer_phone || "").replace(/[^\d+]/g, "");
  const late = isOverdue(w);
  const due = dueInfo(w);
  $("d-info").innerHTML = `
    <div class="m-hero"><b>${escapeHtml(w.product_name || "Chưa ghi tên máy")}</b>${
      w.serial_number ? `<span><i class="fa-solid fa-barcode"></i> ${escapeHtml(w.serial_number)}</span>` : ""
    }</div>
    <div class="m-info-cus">
      <span class="m-avatar">${escapeHtml(name[0].toUpperCase())}</span>
      <div><b>${escapeHtml(name)}</b><span>${w.customer_phone ? escapeHtml(fmtPhone(w.customer_phone)) : "Không có số điện thoại"}</span></div>
    </div>
    ${contactBar(w.customer_phone)}
    <div class="m-info-dates">
      <div><small>Nhận máy</small><b>${validDate(w.receive_date) ? ddmmyyyy(w.receive_date) : "—"}</b><em>${
        validDate(w.receive_date) ? `${hhmm(w.receive_date)} · ${ago(w.receive_date)}` : ""
      }</em></div>
      <div class="${late ? "late" : ""}"><small>Hẹn trả</small><b>${validDate(w.return_date) ? ddmmyyyy(w.return_date) : "Chưa hẹn"}</b><em>${
        due ? escapeHtml(due.detail) : ""
      }</em></div>
    </div>`;
}

function renderStatus() {
  const list = PICK.includes(selectedStatus) ? PICK : [...PICK, selectedStatus];
  $("d-status").innerHTML = list
    .map((s) => {
      const on = s === selectedStatus;
      return `<button type="button" role="radio" aria-checked="${on}" class="m-st ${tone(s)}${on ? " on" : ""}${s === "Đã xong" ? " wide" : ""}" data-status="${escapeHtml(s)}"${
        s === RETURNED ? " disabled" : ""
      }><span class="dot"></span>${escapeHtml(label(s))}</button>`;
    })
    .join("");
}

function galleryImages() {
  const server = parseImageList(current?.image_urls).map(imageSrc);
  return { server, all: [...server, ...getPending().map((p) => p.url)] };
}
function renderGallery() {
  if (!current) return;
  const { server } = galleryImages();
  const pend = getPending();
  $("img-sum").textContent = server.length || pend.length ? `${server.length} đã lưu${pend.length ? ` · ${pend.length} chờ gửi` : ""}` : "";
  if (!server.length && !pend.length) {
    $("gallery").innerHTML = '<div class="m-gallery-empty">Chưa có ảnh. Chụp tình trạng máy để lưu vào phiếu.</div>';
    return;
  }
  $("gallery").innerHTML =
    server.map((src, i) => `<button type="button" class="m-thumb" data-view="${i}"><img src="${escapeHtml(src)}" loading="lazy" alt="Ảnh ${i + 1}" /></button>`).join("") +
    pend
      .map(
        (p, j) => `<div class="m-thumb ${p.state}" data-pid="${p.id}">
          <img src="${p.url}" alt="Ảnh chờ gửi ${j + 1}" data-view="${server.length + j}" />
          <span class="tag">Chờ gửi</span>
          <button type="button" class="rm" data-rm="${p.id}" aria-label="Bỏ ảnh này"><i class="fa-solid fa-xmark"></i></button>
          <span class="state"><i class="fa-solid ${p.state === "failed" ? "fa-triangle-exclamation" : "fa-spinner fa-spin"}"></i></span>
        </div>`,
      )
      .join("");
}

function refreshSave() {
  if (!current) return;
  const v = readForm();
  for (const [k, id] of Object.entries(FIELDS)) $(id).closest(".m-field").classList.toggle("changed", v[k] !== original[k]);
  if (saving) return;
  const n = getPending().length;
  const dirty = formDirty();
  const btn = $("btn-save");
  btn.disabled = !dirty && !n;
  btn.classList.remove("busy");
  const text = btn.disabled ? "Chưa có thay đổi" : dirty && n ? `Lưu & gửi ${n} ảnh` : n ? `Gửi ${n} ảnh` : "Lưu thay đổi";
  btn.innerHTML = `<i class="fa-solid ${btn.disabled ? "fa-check" : "fa-floppy-disk"}"></i> <span>${escapeHtml(text)}</span>`;
}
function setBusy(text) {
  const btn = $("btn-save");
  btn.disabled = true;
  btn.classList.add("busy");
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> <span>${escapeHtml(text)}</span>`;
}

/** Máy tính vừa sửa phiếu đang mở: ô nào kỹ thuật viên chưa sửa thì lấy giá trị mới, ô đang sửa thì giữ nguyên. */
function mergeRemote(t, { quiet = false } = {}) {
  const remote = snapshotOf({ ...current, ...t });
  const mine = readForm();
  const changed =
    Object.keys(remote).some((k) => remote[k] !== original[k]) ||
    ["customer_name", "customer_phone", "receive_date", "return_date"].some((k) => k in t && String(t[k] ?? "") !== String(current[k] ?? ""));
  for (const [k, id] of Object.entries(FIELDS)) if (mine[k] === original[k]) $(id).value = remote[k];
  if (mine.status === original.status) selectedStatus = remote.status;
  current = { ...current, ...t };
  original = remote;
  renderInfo();
  renderStatus();
  renderGallery();
  refreshSave();
  if (changed && !quiet) showToast("Phiếu vừa được cập nhật trên máy tính", "info");
}

function showView(name) {
  $("view-list").hidden = name !== "list";
  $("view-detail").hidden = name !== "detail";
}

async function openTicket(id, { push = true } = {}) {
  id = Number(id);
  if (push) {
    listScroll = window.scrollY;
    history.pushState({ t: id }, "", `#phieu-${id}`);
  }
  const known = tickets.find((w) => Number(w.id) === id);
  clearPending();
  current = known ? { ...known } : { id, ticket_code: "", status: "" };
  original = snapshotOf(current);
  fillForm(original);
  showView("detail");
  window.scrollTo(0, 0);
  renderInfo();
  renderStatus();
  renderGallery();
  refreshSave();
  try {
    const fresh = await getWarrantyByIdAPI(id);
    if (Number(current?.id) !== id) return; // đã chuyển sang phiếu khác
    mergeRemote(fresh, { quiet: true });
  } catch (e) {
    if (Number(current?.id) !== id) return;
    if (known) showToast("Chưa tải được bản mới nhất từ máy tính", "err");
    else {
      showToast(e.message, "err", 4000);
      goBack();
    }
  }
}

function showList() {
  current = null;
  original = null;
  clearPending();
  showView("list");
  renderList();
  window.scrollTo(0, listScroll);
  loadTickets();
}
function goBack() {
  if (history.state?.t) history.back();
  else showList();
}

async function save() {
  if (saving || !current) return;
  const t = current;
  const dirty = formDirty();
  const files = [...getPending()];
  if (!dirty && !files.length) return;
  saving = true;
  try {
    if (dirty) {
      setBusy("Đang lưu…");
      const v = readForm();
      const payload = {
        product_name: v.product_name.trim(),
        serial_number: v.serial_number.trim(),
        issue_description: v.issue_description.trim(),
        note: v.note.trim(),
        status: v.status,
      };
      const saved = await updateTicketAPI(t.id, payload);
      Object.assign(t, saved || payload);
      original = snapshotOf(t);
      fillForm(original);
      const i = tickets.findIndex((w) => w.ticket_code === t.ticket_code);
      if (i >= 0) tickets[i] = { ...tickets[i], ...t };
      renderInfo();
      renderStatus();
    }
    for (const [k, p] of files.entries()) {
      setBusy(`Đang gửi ảnh ${k + 1}/${files.length}…`);
      p.state = "uploading";
      renderGallery();
      try {
        const name = await uploadImageAPI(t.ticket_code, await shrinkImage(p.file));
        removePending(p.id);
        addImageName(t, name);
        const w = tickets.find((x) => x.ticket_code === t.ticket_code);
        if (w) addImageName(w, name);
        renderGallery();
      } catch (e) {
        p.state = "failed";
        renderGallery();
        throw new Error(`Gửi ảnh ${k + 1}/${files.length} lỗi (${e.message}). Bấm nút để gửi lại.`);
      }
    }
    showToast(`Đã lưu phiếu ${t.ticket_code}`);
    // (so mã phiếu: tin cập nhật từ máy chủ có thể đã thay đối tượng current)
    setTimeout(() => current?.ticket_code === t.ticket_code && !isDirty() && goBack(), 700);
  } catch (e) {
    showToast(e.message, "err", 4500);
  } finally {
    saving = false;
    refreshSave();
  }
}

// ================== QUÉT MÃ ==================
const scanErr = (msg) => showToast(msg, "err", 4500);
const scanBusy = (msg) => showToast(msg, "info", 15000);

function scanToSearch() {
  startScan(
    (text) => {
      $("q").value = text;
      query = text;
      $("btn-q-clear").hidden = !text;
      renderList();
      const exact = tickets.filter((w) => [w.serial_number, w.ticket_code].some((v) => v && norm(v) === norm(text)));
      if (exact.length === 1) {
        showToast(`Đã quét: ${text}`);
        openTicket(exact[0].id);
      } else showToast(`Đã quét: ${text}`, "info");
    },
    scanErr,
    scanBusy,
  );
}
function scanSerial() {
  startScan(
    (text) => {
      $("f-serial").value = text;
      refreshSave();
      showToast(`Đã quét serial: ${text}`);
    },
    scanErr,
    scanBusy,
  );
}

// ================== SỰ KIỆN ==================
function bindEvents() {
  $("btn-reload").addEventListener("click", loadTickets);

  $("q").addEventListener("input", (e) => {
    query = e.target.value;
    $("btn-q-clear").hidden = !query;
    renderList();
  });
  $("q").addEventListener("keydown", (e) => e.key === "Enter" && e.target.blur());
  $("btn-q-clear").addEventListener("click", () => {
    $("q").value = query = "";
    $("btn-q-clear").hidden = true;
    renderList();
    $("q").focus();
  });
  $("btn-q-scan").addEventListener("click", scanToSearch);

  $("chips").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-filter]");
    if (!chip) return;
    filter = chip.dataset.filter;
    sessionStorage.setItem(FILTER_KEY, filter);
    renderList();
    $("chips").querySelector(".m-chip.active")?.scrollIntoView({ inline: "nearest", block: "nearest" });
  });

  $("list").addEventListener("click", (e) => {
    if (handleContactClick(e)) return;
    const card = e.target.closest(".m-ticket");
    if (card) {
      e.preventDefault();
      openTicket(card.dataset.id);
      return;
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "reload") {
      loadState = "loading";
      renderList();
      loadTickets();
    } else if (act === "clear-q") $("btn-q-clear").click();
    else if (act === "all") {
      filter = "all";
      sessionStorage.setItem(FILTER_KEY, filter);
      renderList();
    }
  });

  // --- Chi tiết ---
  $("btn-back").addEventListener("click", goBack);
  $("tech-form").addEventListener("input", refreshSave);
  $("tech-form").addEventListener("submit", (e) => e.preventDefault());
  $("d-status").addEventListener("click", (e) => {
    const b = e.target.closest("[data-status]");
    if (!b || b.disabled) return;
    selectedStatus = b.dataset.status;
    renderStatus();
    refreshSave();
  });
  $("btn-scan-serial").addEventListener("click", scanSerial);
  for (const id of ["file-camera", "file-pick"]) {
    $(id).addEventListener("change", (e) => {
      const n = addFiles(e.target.files);
      e.target.value = "";
      if (!n) return;
      renderGallery();
      refreshSave();
    });
  }
  $("gallery").addEventListener("click", (e) => {
    const rm = e.target.closest("[data-rm]");
    if (rm) {
      removePending(Number(rm.dataset.rm));
      renderGallery();
      refreshSave();
      return;
    }
    const v = e.target.closest("[data-view]");
    if (v) {
      history.pushState({ ...(history.state || {}), v: 1 }, "");
      openViewer(galleryImages().all, Number(v.dataset.view));
    }
  });
  $("btn-save").addEventListener("click", save);

  // Nút Back của điện thoại: đóng ảnh / về danh sách (hỏi trước nếu chưa lưu)
  window.addEventListener("popstate", async (e) => {
    const st = e.state || {};
    if (viewerOpen() && !st.v) {
      closeViewer();
      return;
    }
    if (st.t) {
      if (Number(current?.id) !== Number(st.t)) openTicket(st.t, { push: false });
      return;
    }
    if ($("view-detail").hidden) return;
    if (saving) {
      history.pushState({ t: current.id }, "", `#phieu-${current.id}`);
      showToast("Đang lưu, đợi một chút…", "info");
      return;
    }
    if (isDirty()) {
      history.pushState({ t: current.id }, "", `#phieu-${current.id}`);
      const leave = await askConfirm({
        title: "Bỏ thay đổi chưa lưu?",
        text: "Những gì vừa sửa và ảnh chưa gửi của phiếu này sẽ mất.",
        yes: "Bỏ thay đổi",
        no: "Ở lại",
      });
      if (leave) {
        current = null;
        clearPending();
        history.back();
      }
      return;
    }
    showList();
  });

  window.addEventListener("beforeunload", (e) => {
    if (isDirty()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  // Mở lại app (bật màn hình / chuyển từ app khác) -> làm mới danh sách
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !$("view-list").hidden) loadTickets();
  });
}

// ================== KHỞI ĐỘNG ==================
initMobileAuth();
initScanner();
initViewer({ requestClose: () => history.back() });
bindEvents();
renderList();
loadTickets();
subscribeWarrantyEvents({ onTicket: onTicketEvent, onImage: onImageEvent, onConnection: setConnection });
initSettings();
initPullToRefresh(() => (isRepairTab() ? reloadRepairs() : loadTickets()));
initRepair(); // tab "Sửa chữa": xem phiếu sửa + gửi ảnh (js/mobile/repair.js)

// Tải lại trang khi đang mở phiếu (#phieu-12) -> mở lại đúng phiếu; nút Back vẫn về danh sách
{
  const m = /^#phieu-(\d+)$/.exec(location.hash);
  history.replaceState({}, "", location.pathname + location.search);
  if (m) {
    history.pushState({ t: Number(m[1]) }, "", `#phieu-${m[1]}`);
    openTicket(Number(m[1]), { push: false });
  }
}
