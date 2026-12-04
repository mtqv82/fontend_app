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
} from "./api/config.js";
import { showCustomAlert, showConfirm } from "./alert.js";
import { escapeHtml } from "./utils/utils.js";

export async function loadSettingsHTML() {
  try {
    const res = await fetch("./components/settings.html");
    if (!res.ok) throw new Error(res.statusText);

    const html = await res.text();
    const container = document.getElementById("page-settings");

    if (container) {
      container.innerHTML = html;
      initTabs();
      bindServerConnection();
      bindLivePreview();
      await loadSettingsData();
      bindSettingsEvents();
    }
  } catch (error) {
    console.error("Lỗi tải giao diện cài đặt:", error);
  }
}

export async function initSettingsPage() {
  await loadSettingsHTML();
}

// Ô "Kết nối máy chủ": chỉ cần cho bản PC (Electron mở file:// hoặc Live Server).
// Trang mở từ cổng máy chủ (điện thoại) luôn dùng chính địa chỉ đang truy cập.
function bindServerConnection() {
  const box = document.getElementById("server-conn-box");
  const input = document.getElementById("set-server-url");
  const keyInput = document.getElementById("set-server-key");
  const hint = document.getElementById("server-conn-hint");
  const infoBox = document.getElementById("server-auth-info");
  const btnTest = document.getElementById("btn-test-server");
  const btnSave = document.getElementById("btn-save-server");
  if (!box || !input || IS_SERVED_BY_BACKEND) return;

  box.style.display = "";
  input.value = getSavedServerUrl() || BASE_URL;
  if (keyInput) keyInput.value = getAuthCredential();
  hint.textContent = `Đang dùng: ${BASE_URL}${
    getSavedServerUrl() ? "" : " (mặc định)"
  }. Để trống rồi Lưu để quay về ${DEFAULT_SERVER_URL}.`;

  // Trên máy chủ: hiện mã để chia sẻ cho các PC khác / điện thoại.
  fetch(`${API_URL}/auth/info`)
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (!info?.ok || !infoBox) return;
      infoBox.style.display = "";
      infoBox.innerHTML = `<b>Đây là máy chủ.</b> Mã kết nối PC: <code>${escapeHtml(
        info.pc_key,
      )}</code> &nbsp;•&nbsp; PIN điện thoại: <code>${escapeHtml(
        info.mobile_pin,
      )}</code><br><small>Đổi mã: sửa mục "auth" trong lan-config.json rồi khởi động lại server.</small>`;
    })
    .catch(() => {});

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

  btnTest?.addEventListener("click", async () => {
    const url = normalizeServerUrl(input.value);
    if (!url) return showCustomAlert("Địa chỉ không hợp lệ", "error");
    btnTest.disabled = true;
    const status = await testUrl(url, keyInput?.value.trim());
    btnTest.disabled = false;
    showCustomAlert(describe(status, url), status === "ok" ? "success" : "error");
  });

  btnSave?.addEventListener("click", async () => {
    const raw = input.value.trim();
    const url = normalizeServerUrl(raw);
    if (raw && !url) return showCustomAlert("Địa chỉ không hợp lệ", "error");
    const key = keyInput?.value.trim() || "";

    const status = await testUrl(url || DEFAULT_SERVER_URL, key);
    if (status !== "ok") {
      const proceed = await showConfirm({
        title: "Chưa kết nối được máy chủ",
        message: `${describe(status, url || DEFAULT_SERVER_URL)}\nVẫn lưu địa chỉ này?`,
        confirmText: "Vẫn lưu",
      });
      if (!proceed) return;
    }
    saveServerUrl(url);
    saveAuthCredential(key);
    window.location.reload();
  });
}

function initTabs() {
  const tabs = document.querySelectorAll(".qv-set-tab");
  const panels = document.querySelectorAll(".qv-tab-panel");

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((t) => t.classList.remove("active"));
      panels.forEach((p) => p.classList.remove("active"));

      tab.classList.add("active");
      const target = document.getElementById(`tab-panel-${tab.dataset.tab}`);
      if (target) target.classList.add("active");
    });
  });
}

function updateLivePreview() {
  const val = (id) => document.getElementById(id)?.value.trim() || "";
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  setText("prev-name", val("set-name") || "MÁY TÍNH QUỐC VƯỢNG");
  setText(
    "prev-slogan",
    val("set-slogan") || "PC Gaming • Đồ họa • Linh kiện • Sửa chữa",
  );
  setText(
    "prev-address",
    `Địa chỉ: ${val("set-address") || "Chưa cập nhật địa chỉ"}`,
  );

  const sales = val("set-phone-sales");
  const warranty = val("set-phone-warranty");
  const phoneParts = [];
  if (sales) phoneParts.push(`KD: ${sales}`);
  if (warranty) phoneParts.push(`BH: ${warranty}`);
  setText(
    "prev-phones",
    phoneParts.length
      ? phoneParts.join("  •  ")
      : "KD: 0943.17.13.19 • BH: 0904.115.222",
  );

  const socialParts = [];
  if (val("set-website")) socialParts.push(`Web: ${val("set-website")}`);
  if (val("set-fanpage")) socialParts.push(`Page: ${val("set-fanpage")}`);
  if (val("set-facebook")) socialParts.push(`FB: ${val("set-facebook")}`);
  setText("prev-socials", socialParts.join("  •  ") || "maytinhquocvuong.com");

  const paper = val("set-paper-size") || "A4";
  setText("prev-paper-badge", `Khổ ${paper}`);

  const prefixOrder = val("set-prefix-order") || "HD";
  setText("prev-code-sample", `${prefixOrder}-00128`);

  const bankId = val("set-bank-id");
  const bankAcc = val("set-bank-account");
  const bankOwner = val("set-bank-owner").toUpperCase();

  if (bankId && bankAcc) {
    setText(
      "prev-bank-text",
      `${bankId} - STK: ${bankAcc}${bankOwner ? ` (${bankOwner})` : ""}`,
    );
    const qrUrl = `https://img.vietqr.io/image/${bankId}-${bankAcc}-compact.png?accountName=${encodeURIComponent(bankOwner)}`;
    const qrBig = document.getElementById("qv-vietqr-img");
    const qrMini = document.getElementById("prev-qr-mini");
    if (qrBig) qrBig.src = qrUrl;
    if (qrMini) qrMini.src = qrUrl;
    setText(
      "qv-qr-desc",
      `Đang kết nối VietQR: ${bankId} • STK ${bankAcc} ${bankOwner ? `- ${bankOwner}` : ""}`,
    );
  } else {
    setText("prev-bank-text", "Chưa cấu hình tài khoản ngân hàng");
  }

  const terms = val("set-warranty-terms");
  setText(
    "prev-terms",
    terms ||
      "- Bảo hành theo tem và phiếu của cửa hàng.\n- Không bảo hành cháy nổ, vào nước, cong chân socket.",
  );

  setText(
    "prev-thanks",
    val("set-footer-note") || "Cảm ơn quý khách đã tin tưởng Quốc Vượng PC!",
  );
}

function bindLivePreview() {
  const form = document.getElementById("form-settings");
  if (!form) return;
  form.addEventListener("input", updateLivePreview);
  form.addEventListener("change", updateLivePreview);
}

async function loadSettingsData() {
  const data = await getSettings();
  if (!data) {
    updateLivePreview();
    return;
  }

  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el && val !== undefined && val !== null) el.value = val;
  };

  setVal("set-name", data.name);
  setVal("set-slogan", data.slogan);
  setVal("set-address", data.address);
  setVal("set-tax-code", data.tax_code);
  setVal("set-phone-sales", data.phoneSales);
  setVal("set-phone-warranty", data.phoneWarranty);
  setVal("set-fanpage", data.fanpage);
  setVal("set-facebook", data.facebook);
  setVal("set-website", data.website);
  setVal("set-bank-id", data.bank_id);
  setVal("set-bank-account", data.bank_account);
  setVal("set-bank-owner", data.bank_owner);
  setVal("set-paper-size", data.paper_size || "A4");
  setVal("set-prefix-order", data.prefix_order || "HD");
  setVal("set-prefix-warranty", data.prefix_warranty || "BH");
  setVal("set-low-stock", data.low_stock_limit || 3);
  setVal("set-footer-note", data.footer_note);
  setVal("set-warranty-terms", data.warranty_terms);

  updateLivePreview();
}

function bindSettingsEvents() {
  const form = document.getElementById("form-settings");
  const reloadBtn = document.getElementById("btn-reload-settings");

  if (reloadBtn) {
    reloadBtn.addEventListener("click", async () => {
      await loadSettingsData();
    });
  }

  if (!form) return;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const dataToSave = {
      name: document.getElementById("set-name")?.value.trim() || "",
      slogan: document.getElementById("set-slogan")?.value.trim() || "",
      address: document.getElementById("set-address")?.value.trim() || "",
      tax_code: document.getElementById("set-tax-code")?.value.trim() || "",
      phoneSales:
        document.getElementById("set-phone-sales")?.value.trim() || "",
      phoneWarranty:
        document.getElementById("set-phone-warranty")?.value.trim() || "",
      fanpage: document.getElementById("set-fanpage")?.value.trim() || "",
      facebook: document.getElementById("set-facebook")?.value.trim() || "",
      website: document.getElementById("set-website")?.value.trim() || "",
      bank_id: document.getElementById("set-bank-id")?.value.trim() || "",
      bank_account:
        document.getElementById("set-bank-account")?.value.trim() || "",
      bank_owner:
        document.getElementById("set-bank-owner")?.value.trim().toUpperCase() ||
        "",
      paper_size: document.getElementById("set-paper-size")?.value || "A4",
      prefix_order:
        document.getElementById("set-prefix-order")?.value.trim() || "HD",
      prefix_warranty:
        document.getElementById("set-prefix-warranty")?.value.trim() || "BH",
      low_stock_limit:
        Number(document.getElementById("set-low-stock")?.value) || 3,
      footer_note:
        document.getElementById("set-footer-note")?.value.trim() || "",
      warranty_terms:
        document.getElementById("set-warranty-terms")?.value.trim() || "",
    };

    const msgBox = document.getElementById("set-message");
    if (msgBox) {
      msgBox.className = "qv-set-msg loading";
      msgBox.textContent = "Đang lưu cấu hình...";
    }

    const result = await updateSettings(dataToSave);

    if (!msgBox) return;

    if (result && result.success) {
      msgBox.className = "qv-set-msg success";
      msgBox.textContent = "Đã lưu cấu hình thành công!";
      setTimeout(() => {
        msgBox.className = "qv-set-msg";
      }, 3000);
    } else {
      msgBox.className = "qv-set-msg error";
      msgBox.textContent = "Lỗi khi lưu. Vui lòng kiểm tra lại kết nối!";
    }
  });
}
