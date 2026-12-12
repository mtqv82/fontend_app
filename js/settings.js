import { getSettings, updateSettings } from "./api.js";
import {
  API_URL,
  AUTH_HEADER,
  BASE_URL,
  getAuthCredential,
  saveAuthCredential,
  DEFAULT_SERVER_URL,
  IS_SERVED_BY_BACKEND,
  getSavedServerUrl,
  normalizeServerUrl,
  saveServerUrl,
  getDevice,
  isDeviceToken,
} from "./api/config.js";
import { showCustomAlert, showConfirm } from "./alert.js";
import { escapeHtml, invoiceCode } from "./utils/utils.js";
import { setLowStockLimit } from "./products/product-filter.js";

// Ô trên form -> cột trong bảng store_settings (backend kiểm tra lại y hệt)
const FIELDS = [
  { id: "set-name", key: "name", max: 255 },
  { id: "set-slogan", key: "slogan", max: 255 },
  { id: "set-address", key: "address", max: 255 },
  { id: "set-tax-code", key: "tax_code", max: 50 },
  { id: "set-phone-sales", key: "phoneSales", max: 255 },
  { id: "set-phone-warranty", key: "phoneWarranty", max: 255 },
  { id: "set-fanpage", key: "fanpage", max: 255 },
  { id: "set-facebook", key: "facebook", max: 255 },
  { id: "set-website", key: "website", max: 255 },
  { id: "set-prefix-order", key: "prefix_order", fallback: "HD" },
  { id: "set-prefix-warranty", key: "prefix_warranty", fallback: "BH" },
  { id: "set-low-stock", key: "low_stock_limit", fallback: "3" },
  { id: "set-footer-note", key: "footer_note", max: 255 },
  { id: "set-warranty-terms", key: "warranty_terms", max: 5000 },
];
// Khổ giấy in hóa đơn (A5 là khổ đang in từ trước)
const PAPERS = ["A5", "A4"];
const SAMPLE_TERMS = [
  "- Bảo hành theo tem nhà phân phối và phiếu bảo hành của cửa hàng.",
  "- Sản phẩm bảo hành phải còn tem, không bị rách hoặc sửa chữa.",
  "- Không bảo hành sản phẩm cháy nổ, vào nước, cong chân socket, rơi vỡ hoặc tự ý tháo lắp.",
  "- Thời gian xử lý bảo hành từ 3 – 15 ngày làm việc tùy hãng.",
].join("\n");

const $ = (id) => document.getElementById(id);
// baseline: giá trị đã lưu (để biết ô nào đổi)
const st = { baseline: null, saving: false, loaded: false, savedAt: null };

/** Bỏ dấu tiếng Việt (tiền tố mã phiếu chỉ gồm chữ không dấu + số) */
export const stripVietnamese = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");

export async function loadSettingsHTML() {
  try {
    const res = await fetch("./components/settings.html");
    if (!res.ok) throw new Error(res.statusText);
    const container = document.getElementById("page-settings");
    if (container) {
      container.innerHTML = await res.text();
      bindServerConnection();
      bindForm();
      bindNav();
      await loadSettingsData();
    }
  } catch (error) {
    console.error("Lỗi tải giao diện cài đặt:", error);
  }
}

export async function initSettingsPage() {
  await loadSettingsHTML();
}

// ================== ĐỌC / GHI FORM ==================
function paperValue() {
  return document.querySelector('#set-paper-size input[name="paper_size"]:checked')?.value || "A5";
}

/** Giá trị hiện tại trên form, đã chuẩn hóa như khi lưu */
export function readForm() {
  const data = {};
  for (const f of FIELDS) {
    const raw = $(f.id)?.value ?? "";
    data[f.key] = String(raw).trim();
  }
  data.prefix_order = data.prefix_order.toUpperCase();
  data.prefix_warranty = data.prefix_warranty.toUpperCase();
  data.paper_size = paperValue();
  return data;
}

function fillForm(data) {
  for (const f of FIELDS) {
    const el = $(f.id);
    if (!el) continue;
    let v = data[f.key];
    if (v === null || v === undefined || v === "") v = f.fallback ?? "";
    el.value = String(v);
  }
  const paper = PAPERS.includes(String(data.paper_size || "").toUpperCase()) ? String(data.paper_size).toUpperCase() : "A5";
  document.querySelectorAll('#set-paper-size input[name="paper_size"]').forEach((r) => (r.checked = r.value === paper));
}

/** Kiểm tra giống backend. Trả về { [id]: "lỗi" } */
export function validate(data) {
  const errors = {};
  if (!data.name) errors["set-name"] = "Chưa nhập tên cửa hàng";
  for (const f of FIELDS) {
    if (f.max && data[f.key].length > f.max) errors[f.id] = `Dài quá ${f.max} ký tự`;
  }
  for (const [id, key] of [["set-prefix-order", "prefix_order"], ["set-prefix-warranty", "prefix_warranty"]]) {
    if (data[key] && !/^[A-Z0-9]{1,10}$/.test(data[key])) errors[id] = "Chỉ gồm chữ không dấu và số, tối đa 10 ký tự";
  }
  if (data.low_stock_limit !== "") {
    const n = Number(data.low_stock_limit);
    if (!Number.isInteger(n) || n < 0 || n > 1000) errors["set-low-stock"] = "Nhập số nguyên từ 0 đến 1000";
  }
  return errors;
}

function showFieldErrors(errors) {
  document.querySelectorAll("#form-settings [data-err-for]").forEach((el) => {
    const msg = errors[el.dataset.errFor] || "";
    el.textContent = msg;
    $(el.dataset.errFor)?.classList.toggle("is-invalid", !!msg);
  });
}

// ================== TRẠNG THÁI LƯU ==================
const changedKeys = () => {
  if (!st.baseline) return [];
  const cur = readForm();
  return Object.keys(cur).filter((k) => cur[k] !== st.baseline[k]);
};

function setMessage(text, tone = "") {
  const msg = $("set-message");
  if (!msg) return;
  msg.className = `st-msg ${tone}`;
  msg.innerHTML = text;
}

function refreshSaveState() {
  const changed = changedKeys();
  const dirty = changed.length > 0;
  $("st-savebar")?.classList.toggle("is-dirty", dirty);
  const save = $("btn-save-settings");
  if (save) save.disabled = st.saving || !st.loaded || !dirty;
  const undo = $("btn-undo-settings");
  if (undo) undo.hidden = !dirty;
  if (st.saving) return;
  if (!st.loaded) return;
  if (dirty) {
    setMessage(`<i class="fa-solid fa-pen"></i> Có ${changed.length} mục thay đổi chưa lưu`, "warn");
  } else if (st.savedAt) {
    setMessage(`<i class="fa-solid fa-circle-check"></i> Đã lưu lúc ${st.savedAt}`, "ok");
  } else {
    setMessage(`<i class="fa-solid fa-circle-check"></i> Mọi thông tin đã được lưu`, "muted");
  }
}

async function loadSettingsData() {
  const data = await getSettings();
  if (!data || data.error) {
    // Không có số liệu gốc -> khóa nút Lưu để không ghi đè cấu hình thật bằng form trống
    st.loaded = false;
    st.baseline = null;
    updateLivePreview();
    refreshSaveState();
    setMessage(
      `<i class="fa-solid fa-triangle-exclamation"></i> Không tải được cấu hình${data?.error ? `: ${escapeHtml(data.error)}` : " — kiểm tra kết nối máy chủ rồi bấm Tải lại"}`,
      "error",
    );
    return false;
  }
  fillForm(data);
  st.baseline = readForm();
  st.loaded = true;
  showFieldErrors({});
  updateLivePreview();
  refreshSaveState();
  setLowStockLimit(st.baseline.low_stock_limit);
  return true;
}

async function saveSettings() {
  if (st.saving || !st.loaded) return;
  const data = readForm();
  const errors = validate(data);
  showFieldErrors(errors);
  const firstBad = Object.keys(errors)[0];
  if (firstBad) {
    $(firstBad)?.scrollIntoView({ behavior: "smooth", block: "center" });
    $(firstBad)?.focus({ preventScroll: true });
    setMessage(`<i class="fa-solid fa-triangle-exclamation"></i> Còn ${Object.keys(errors).length} ô chưa hợp lệ`, "error");
    return;
  }
  // Chỉ gửi các ô đã đổi (backend giữ nguyên ô không gửi)
  const changed = changedKeys();
  if (!changed.length) return refreshSaveState();
  const payload = Object.fromEntries(changed.map((k) => [k, data[k]]));

  st.saving = true;
  const btn = $("btn-save-settings");
  if (btn) btn.disabled = true;
  setMessage(`<i class="fa-solid fa-spinner fa-spin"></i> Đang lưu...`, "muted");
  const result = await updateSettings(payload);
  st.saving = false;

  if (result && result.success) {
    if (result.settings) fillForm(result.settings);
    st.baseline = readForm();
    st.savedAt = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    updateLivePreview();
    refreshSaveState();
    setLowStockLimit(st.baseline.low_stock_limit);
    window.dispatchEvent(new CustomEvent("qv-settings-saved", { detail: st.baseline }));
    // Nháy thanh lưu để thấy đã lưu xong
    const bar = $("st-savebar");
    bar?.classList.remove("flash");
    void bar?.offsetWidth;
    bar?.classList.add("flash");
  } else {
    const msg = result?.error || "Không lưu được. Kiểm tra kết nối máy chủ!";
    refreshSaveState();
    setMessage(`<i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(msg)}`, "error");
    showCustomAlert(msg, "error", "Chưa lưu được");
  }
}

// ================== SỰ KIỆN FORM ==================
function bindForm() {
  const form = $("form-settings");
  if (!form) return;

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    saveSettings();
  });

  form.addEventListener("input", (e) => {
    const t = e.target;
    // Tiền tố: chữ hoa không dấu + số
    if (t.id === "set-prefix-order" || t.id === "set-prefix-warranty") {
      const clean = stripVietnamese(t.value).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
      if (clean !== t.value) t.value = clean;
    }
    if (t.matches?.(".is-invalid")) {
      const err = validate(readForm())[t.id];
      if (!err) showFieldErrors({ ...currentErrors(), [t.id]: "" });
    }
    updateLivePreview();
    refreshSaveState();
  });
  form.addEventListener("change", (e) => {
    updateLivePreview();
    refreshSaveState();
  });

  // Nút +/- mức cảnh báo tồn kho
  form.querySelector(".st-stepper")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-step]");
    if (!b) return;
    const input = $("set-low-stock");
    const n = Math.round(Number(input.value) || 0) + Number(b.dataset.step);
    input.value = String(Math.min(1000, Math.max(0, n)));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  $("st-terms-sample")?.addEventListener("click", () => {
    const ta = $("set-warranty-terms");
    if (!ta) return;
    ta.value = ta.value.trim() ? `${ta.value.trimEnd()}\n${SAMPLE_TERMS}` : SAMPLE_TERMS;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.focus();
  });

  $("btn-undo-settings")?.addEventListener("click", () => {
    if (!st.baseline) return;
    fillForm(st.baseline);
    showFieldErrors({});
    updateLivePreview();
    refreshSaveState();
  });

  $("btn-reload-settings")?.addEventListener("click", async () => {
    if (changedKeys().length) {
      const ok = await showConfirm({
        title: "Bỏ thay đổi chưa lưu?",
        message: "Tải lại sẽ bỏ các thay đổi bạn chưa lưu.",
        confirmText: "Tải lại",
        cancelText: "Ở lại",
        type: "warning",
      });
      if (!ok) return;
    }
    const btn = $("btn-reload-settings");
    btn?.querySelector("i")?.classList.add("fa-spin");
    await loadSettingsData();
    btn?.querySelector("i")?.classList.remove("fa-spin");
  });

  // Ctrl+S khi đang mở trang Cài đặt
  if (!window.__qvSettingsKeys) {
    window.__qvSettingsKeys = true;
    document.addEventListener("keydown", (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "s") return;
      if (!$("page-settings")?.classList.contains("active")) return;
      e.preventDefault();
      saveSettings();
    });
  }

  // Đếm ký tự
  updateCounters();
}

function currentErrors() {
  const out = {};
  document.querySelectorAll("#form-settings [data-err-for]").forEach((el) => {
    if (el.textContent) out[el.dataset.errFor] = el.textContent;
  });
  return out;
}

function updateCounters() {
  document.querySelectorAll("#form-settings [data-count-for]").forEach((el) => {
    const input = $(el.dataset.countFor);
    if (!input) return;
    const len = input.value.length;
    const max = Number(input.maxLength) || 0;
    const lines = input.tagName === "TEXTAREA" ? input.value.split("\n").filter((l) => l.trim()).length : 0;
    el.textContent = `${lines ? `${lines} dòng · ` : ""}${len}/${max}`;
    el.classList.toggle("near", max && len > max * 0.9);
  });
}

// Thanh mục: bấm để cuộn tới, tự sáng mục đang xem khi cuộn
function bindNav() {
  const nav = $("st-nav");
  const scroller = document.querySelector(".content-wrapper");
  if (!nav || !scroller) return;
  // Vừa bấm mục -> giữ nguyên mục đó cho tới khi cuộn xong (mục cuối không cuộn lên đầu được)
  let locked = false;
  let lockTimer = 0;
  const lockFor = (ms) => {
    locked = true;
    clearTimeout(lockTimer);
    lockTimer = setTimeout(() => (locked = false), ms);
  };
  // Lăn chuột trên thanh mục -> cuộn ngang (thanh cuộn ngang bị ẩn)
  nav.addEventListener(
    "wheel",
    (e) => {
      if (nav.scrollWidth <= nav.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      nav.scrollLeft += e.deltaY;
    },
    { passive: false },
  );
  nav.addEventListener("click", (e) => {
    const a = e.target.closest("a[href^='#']");
    if (!a) return;
    e.preventDefault();
    const target = document.querySelector(a.getAttribute("href"));
    if (!target) return;
    setActiveNav(a.getAttribute("href"));
    lockFor(1000);
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  let frame = 0;
  scroller.addEventListener(
    "scroll",
    () => {
      if (locked) return lockFor(160);
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        spySection(scroller);
      });
    },
    { passive: true },
  );
}

/** Mục đang xem = mục cuối cùng đã cuộn qua mép trên; cuộn hết trang thì lấy mục cuối còn thấy */
function spySection(scroller) {
  if (!$("page-settings")?.classList.contains("active")) return;
  const sections = [...document.querySelectorAll("#form-settings > section:not([hidden])")];
  if (!sections.length) return;
  const box = scroller.getBoundingClientRect();
  let current = sections[0];
  for (const s of sections) if (s.getBoundingClientRect().top <= box.top + 90) current = s;
  if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) {
    const seen = sections.filter((s) => s.getBoundingClientRect().top < box.bottom - 120);
    current = seen[seen.length - 1] || current;
  }
  setActiveNav(`#${current.id}`);
}

function setActiveNav(href) {
  document.querySelectorAll("#st-nav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === href));
  // Thanh mục dài hơn khung (màn nhỏ / máy khách có thêm "Kết nối") -> cuộn ngang cho mục đang xem lộ ra
  const nav = $("st-nav");
  const a = nav?.querySelector("a.active");
  if (!a || nav.scrollWidth <= nav.clientWidth) return;
  const nr = nav.getBoundingClientRect();
  const ar = a.getBoundingClientRect();
  if (ar.left < nr.left) nav.scrollLeft -= nr.left - ar.left + 8;
  else if (ar.right > nr.right) nav.scrollLeft += ar.right - nr.right + 8;
}

// ================== XEM TRƯỚC ==================
export function updateLivePreview() {
  const d = readForm();
  const setText = (id, text) => {
    const el = $(id);
    if (el) el.textContent = text;
  };
  const show = (id, on) => {
    const el = $(id);
    if (el) el.hidden = !on;
  };

  setText("prev-name", d.name || "TÊN CỬA HÀNG");
  setText("prev-slogan", d.slogan);
  show("prev-slogan", !!d.slogan);
  setText("prev-address", d.address ? `Địa chỉ: ${d.address}` : "Địa chỉ: (chưa nhập)");
  const phones = [d.phoneSales && `Kinh doanh: ${d.phoneSales}`, d.phoneWarranty && `Bảo hành: ${d.phoneWarranty}`].filter(Boolean);
  setText("prev-phones", phones.join(" • "));
  show("prev-phones", phones.length > 0);
  const socials = [d.fanpage && `Fanpage: ${d.fanpage}`, d.facebook && `Facebook: ${d.facebook}`, d.website && `Web: ${d.website}`].filter(Boolean);
  setText("prev-socials", socials.join(" • "));
  show("prev-socials", socials.length > 0);
  setText("prev-tax", d.tax_code ? `MST: ${d.tax_code}` : "");
  show("prev-tax", !!d.tax_code);

  // Khổ giấy + mã phiếu mẫu
  setText("prev-paper-badge", `Khổ ${d.paper_size}`);
  const receipt = $("st-receipt");
  if (receipt) receipt.dataset.paper = d.paper_size;
  const po = d.prefix_order || "HD";
  const pw = d.prefix_warranty || "BH";
  setText("prev-code-sample", invoiceCode(128, po));
  setText("st-sample-order", invoiceCode(128, po));
  // Mã phiếu bảo hành = tiền tố + ngày nhận (ddmmyy) + số ngẫu nhiên, như máy chủ tạo
  const now = new Date();
  const ddmmyy = [now.getDate(), now.getMonth() + 1, now.getFullYear() % 100].map((n) => String(n).padStart(2, "0")).join("");
  setText("st-sample-warranty", `${pw}${ddmmyy}-4821`);

  const terms = d.warranty_terms
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const termsBox = $("prev-terms");
  if (termsBox) termsBox.innerHTML = terms.map((l) => `<p>${escapeHtml(l)}</p>`).join("");
  show("prev-terms-box", terms.length > 0);
  setText("prev-thanks", d.footer_note);
  show("prev-thanks", !!d.footer_note);
  updateCounters();
}

// ================== KẾT NỐI MÁY CHỦ ==================
// Chỉ cần cho bản PC (Electron mở file:// hoặc Live Server).
// Trang mở từ cổng máy chủ (điện thoại) luôn dùng chính địa chỉ đang truy cập.
function bindServerConnection() {
  const box = $("server-conn-box");
  const input = $("set-server-url");
  const keyInput = $("set-server-key");
  const hint = $("server-conn-hint");
  const infoBox = $("server-auth-info");
  const btnTest = $("btn-test-server");
  const btnSave = $("btn-save-server");
  const result = $("st-server-result");
  if (!box || !input || IS_SERVED_BY_BACKEND) return;

  box.hidden = false;
  const navLink = $("st-nav-server");
  if (navLink) navLink.hidden = false;
  input.value = getSavedServerUrl() || BASE_URL;
  // Máy đã có mã riêng: không hiện mã đó; chỉ nhập mã kết nối chung khi cần (vd đổi máy chủ / máy bị xóa)
  if (keyInput) keyInput.value = isDeviceToken(getAuthCredential()) ? "" : getAuthCredential();
  hint.textContent = `Đang dùng: ${BASE_URL}${getSavedServerUrl() ? "" : " (mặc định)"}. Để trống rồi Lưu để quay về ${DEFAULT_SERVER_URL}.`;

  $("st-toggle-key")?.addEventListener("click", (e) => {
    const btn = e.currentTarget;
    const showKey = keyInput.type === "password";
    keyInput.type = showKey ? "text" : "password";
    btn.innerHTML = `<i class="fa-solid fa-eye${showKey ? "-slash" : ""}"></i>`;
  });

  // Trên máy chủ: hiện mã để chia sẻ cho các PC khác / điện thoại
  fetch(`${API_URL}/auth/info`)
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (!info?.ok || !infoBox) return;
      infoBox.hidden = false;
      infoBox.innerHTML = `
        <div class="st-auth-title"><i class="fa-solid fa-server"></i> Đây là máy chủ — đưa mã dưới đây cho máy khác kết nối</div>
        <div class="st-auth-codes">
          <span>Mã kết nối PC <code>${escapeHtml(info.pc_key)}</code>
            <button type="button" class="st-copy" data-copy="${escapeHtml(info.pc_key)}" title="Sao chép"><i class="fa-regular fa-copy"></i></button></span>
          <span>PIN điện thoại <code>${escapeHtml(info.mobile_pin)}</code>
            <button type="button" class="st-copy" data-copy="${escapeHtml(info.mobile_pin)}" title="Sao chép"><i class="fa-regular fa-copy"></i></button></span>
        </div>
        <small>Máy nhập mã này được duyệt ngay. Đổi mã / đổi PIN / xem các máy đã kết nối: Cài đặt → Thiết bị.</small>`;
    })
    .catch(() => {});
  infoBox?.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
      b.innerHTML = '<i class="fa-solid fa-check"></i>';
      b.classList.add("done");
      setTimeout(() => {
        b.innerHTML = '<i class="fa-regular fa-copy"></i>';
        b.classList.remove("done");
      }, 1500);
    } catch {
      showCustomAlert("Không sao chép được, hãy chép tay", "error");
    }
  });

  /** "ok" | "auth" (sai/thiếu mã) | "fail" (không kết nối được) */
  const testUrl = async (url, key) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    try {
      const res = await fetch(`${url}/api/system/info`, {
        signal: ctrl.signal,
        headers: key ? { [AUTH_HEADER]: key } : {},
      });
      if (res.ok) return "ok";
      return res.status === 401 || res.status === 403 ? "auth" : "fail";
    } catch {
      return "fail";
    } finally {
      clearTimeout(timer);
    }
  };
  const describe = (status, url) =>
    status === "ok"
      ? `Kết nối tới ${url} thành công!`
      : status === "auth"
        ? `Đã thấy máy chủ ${url} nhưng mã kết nối sai hoặc chưa nhập.`
        : `Không kết nối được tới ${url}`;
  const showResult = (status, url) => {
    if (!result) return;
    result.className = `st-server-result ${status === "ok" ? "ok" : "error"}`;
    result.innerHTML = `<i class="fa-solid ${status === "ok" ? "fa-circle-check" : "fa-circle-xmark"}"></i> ${escapeHtml(describe(status, url))}`;
  };

  btnTest?.addEventListener("click", async () => {
    const url = normalizeServerUrl(input.value);
    if (!url) return showCustomAlert("Địa chỉ không hợp lệ", "error");
    btnTest.disabled = true;
    if (result) {
      result.className = "st-server-result";
      result.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang kiểm tra...';
    }
    const status = await testUrl(url, keyInput?.value.trim() || getAuthCredential());
    btnTest.disabled = false;
    showResult(status, url);
  });

  btnSave?.addEventListener("click", async () => {
    const raw = input.value.trim();
    const url = normalizeServerUrl(raw);
    if (raw && !url) return showCustomAlert("Địa chỉ không hợp lệ", "error");
    const key = keyInput?.value.trim() || "";

    btnSave.disabled = true;
    const status = await testUrl(url || DEFAULT_SERVER_URL, key || getAuthCredential());
    btnSave.disabled = false;
    showResult(status, url || DEFAULT_SERVER_URL);
    if (status !== "ok") {
      const proceed = await showConfirm({
        title: "Chưa kết nối được máy chủ",
        message: `${describe(status, url || DEFAULT_SERVER_URL)}\nVẫn lưu địa chỉ này?`,
        confirmText: "Vẫn lưu",
      });
      if (!proceed) return;
    }
    if (changedKeys().length) {
      const ok = await showConfirm({
        title: "Còn cấu hình cửa hàng chưa lưu",
        message: "Trang sẽ tải lại và bỏ các thay đổi chưa lưu ở trên. Tiếp tục?",
        confirmText: "Tiếp tục",
        cancelText: "Ở lại",
        type: "warning",
      });
      if (!ok) return;
    }
    saveServerUrl(url);
    // Để trống mà máy đã có mã riêng: giữ mã riêng. Nhập mã chung: lúc tải lại máy tự xin kết nối bằng mã đó (js/api/device.js)
    if (key || !getDevice()) saveAuthCredential(key);
    window.location.reload();
  });
}
