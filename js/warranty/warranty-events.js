import { allWarranties, toDateInput } from "./warranty-core.js";
import { openWrModal, showCustomerSuggest, stopWrEditing } from "./warranty-modal.js";
import { renderWarrantyGallery, openImageLightbox, openGalleryImage } from "./warranty-render.js";
import { runLookup, closeLookup, getLookupItem, prefillFromItem } from "./warranty-lookup.js";
import { printWarrantyTicket } from "./warranty-print.js";
import {
  createWarranty,
  updateWarranty,
  updateWarrantyStatus,
  deleteWarranty,
  lookupWarranty,
} from "../api/warranties.js";
import { fetchServerInfo } from "../api/system.js";
import { showCustomAlert, showConfirm } from "../alert.js";
import { escapeHtml } from "../utils/utils.js";

const $ = (id) => document.getElementById(id);
const findW = (id) => allWarranties.find((x) => String(x.id) === String(id));
const inWarrantyPage = (el) => !!el.closest?.("#page-warranties, #wr-main-modal, #wr-lightbox");

export function initWarrantyEvents({ onFilter, onReload }) {
  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!(t instanceof Element) || !inWarrantyPage(t)) return;

    // --- Lightbox
    if (t.id === "wr-lightbox-close" || t.id === "wr-lightbox") return closeLightbox();
    // --- Ảnh trong bảng / trong modal
    const thumb = t.closest(".btn-view-warranty-images");
    if (thumb) return openImageLightbox(findW(thumb.dataset.id)?.image_urls);
    const gimg = t.closest(".wv-gimg");
    if (gimg) return openGalleryImage(gimg.dataset.gidx);

    // --- Tạo / đóng modal
    if (t.closest("#btn-add-warranty")) {
      e.preventDefault();
      openNew(null);
      return;
    }
    if (t.closest("#wr-btn-x") || t.closest("#wr-btn-cancel")) {
      e.preventDefault();
      return closeModalUI();
    }
    if (t.closest("#wr-btn-qr")) {
      e.preventDefault();
      return toggleQRContainer();
    }
    if (t.closest("#wv-btn-save-print")) return saveForm({ onReload, print: true });
    if (t.closest("#wv-btn-delete")) return handleDelete(onReload);
    const quick = t.closest(".wv-quick-dates [data-days]");
    if (quick) return setReturnIn(Number(quick.dataset.days));

    // --- Tab lọc + thẻ thống kê
    const tab = t.closest(".w-tab");
    if (tab) return activateTab(tab.dataset.status, onFilter);
    const jump = t.closest(".wv-stat[data-jump]");
    if (jump) return activateTab(jump.dataset.jump, onFilter);

    // --- Tra cứu
    if (t.closest("#btn-hero-search")) return runLookup($("warranty-hero-search")?.value);
    if (t.closest("#wv-lookup-close")) return closeLookup();
    const lrCreate = t.closest("[data-lr-create]");
    if (lrCreate) {
      const it = getLookupItem(lrCreate.dataset.lrCreate);
      if (it) openNew(prefillFromItem(it, $("warranty-hero-search")?.value || ""));
      return;
    }
    if (t.closest("[data-lr-blank]")) {
      const q = ($("warranty-hero-search")?.value || "").trim();
      const isPhone = /^0\d{8,10}$/.test(q.replace(/\D/g, "")) && q.replace(/[\s.]/g, "").length === q.replace(/\D/g, "").length;
      openNew(isPhone ? { customer_phone: q } : { serial_number: q });
      return;
    }
    const openT = t.closest("[data-open-ticket]");
    if (openT) {
      e.preventDefault();
      return handleEditWarranty(openT.dataset.openTicket);
    }

    // --- Dòng trong bảng
    const printBtn = t.closest(".wv-btn-print");
    if (printBtn) {
      const w = findW(printBtn.dataset.id);
      if (w) printWarrantyTicket(w);
      return;
    }
    const editBtn = t.closest(".btn-edit-warranty");
    if (editBtn) return handleEditWarranty(editBtn.dataset.id);
    const row = t.closest(".wv-row-item");
    if (row && !t.closest("select, button, a, input")) return handleEditWarranty(row.dataset.id);

    // --- Gợi ý khách
    if (t.id === "wr-cus-name") showCustomerSuggest(t.value, allWarranties);
    handleCustomerSuggestClick(e);
  });

  document.addEventListener("input", (e) => {
    const id = e.target.id;
    if (id === "warranty-search") onFilter();
    if (id === "warranty-hero-search" && !e.target.value.trim()) closeLookup();
    if (id === "wr-cus-name") showCustomerSuggest(e.target.value, allWarranties);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.id === "warranty-hero-search") {
      e.preventDefault();
      runLookup(e.target.value);
    }
    if (e.key === "Escape") {
      if ($("wr-lightbox")?.style.display === "flex") closeLightbox();
      else if ($("wr-main-modal")?.style.display === "flex") closeModalUI();
    }
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.classList?.contains("wv-status") && t.dataset.id) changeStatus(t, onReload, onFilter);
    if (t.id === "wr-serial") checkSerial(t.value);
  });

  document.addEventListener("submit", async (e) => {
    if (e.target.id === "wr-form") {
      e.preventDefault();
      await saveForm({ onReload, print: false });
    }
  });
}

function activateTab(status, onFilter) {
  document.querySelectorAll(".wv-tabs .w-tab").forEach((x) => x.classList.toggle("active", x.dataset.status === status));
  onFilter();
}

function openNew(prefill) {
  openWrModal(null, prefill);
  resetModalUI();
  if (prefill?.serial_number) checkSerial(prefill.serial_number);
}

function resetModalUI() {
  if ($("wr-header-ticket-code")) $("wr-header-ticket-code").innerText = "";
  if ($("wr-ticket-code-hidden")) $("wr-ticket-code-hidden").value = "";
  if ($("wr-qr-container")) $("wr-qr-container").style.display = "none";
  renderWarrantyGallery([]);
}

function closeModalUI() {
  stopWrEditing();
  $("wr-main-modal")?.style.setProperty("display", "none", "important");
  if ($("wr-qr-container")) $("wr-qr-container").style.display = "none";
}

function closeLightbox() {
  if ($("wr-lightbox")) $("wr-lightbox").style.display = "none";
}

let serverInfo = null;
async function toggleQRContainer() {
  const box = $("wr-qr-container");
  if (!box) return;
  if (box.style.display === "flex") {
    box.style.display = "none";
    return;
  }
  const code = $("wr-ticket-code-hidden")?.value;
  const target = $("qrcode-box");
  if (!code) {
    target.innerHTML = `Lưu phiếu trước, sau đó mới gửi ảnh từ điện thoại vào phiếu được.`;
  } else {
    if (!serverInfo) serverInfo = await fetchServerInfo();
    const url = serverInfo?.base_url || location.origin;
    target.innerHTML = `Trên điện thoại (cùng WiFi):<ol>
      <li>Mở <b>${escapeHtml(url)}</b></li>
      <li>Chọn phiếu <b>${escapeHtml(code)}</b></li>
      <li>Chụp ảnh – ảnh tự hiện ở đây</li></ol>`;
  }
  box.style.display = "flex";
}

function setReturnIn(days) {
  const base = $("wr-receive-date")?.value ? new Date($("wr-receive-date").value + "T00:00:00") : new Date();
  base.setDate(base.getDate() + days);
  $("wr-return-date").value = toDateInput(base);
}

function handleEditWarranty(id) {
  const w = findW(id);
  if (!w) return;
  openWrModal(w);
  if ($("wr-header-ticket-code")) $("wr-header-ticket-code").innerText = w.ticket_code || "";
  if ($("wr-ticket-code-hidden")) $("wr-ticket-code-hidden").value = w.ticket_code || "";
  if ($("wr-qr-container")) $("wr-qr-container").style.display = "none";
  renderWarrantyGallery(w.image_urls);
}

/** Tạo phiếu mới: tự tra hạn BH theo serial vừa nhập */
let serialSeq = 0;
async function checkSerial(serial) {
  const box = $("wv-serial-check");
  if (!box) return;
  serial = String(serial || "").trim();
  if ($("wr-id")?.value || serial.length < 3) {
    box.hidden = true;
    return;
  }
  const seq = ++serialSeq;
  let items = [];
  try {
    items = await lookupWarranty(serial);
  } catch {
    return;
  }
  if (seq !== serialSeq) return;
  const it = items.find((x) => x.matched_serial);
  if (!it) {
    box.className = "wv-serial-check none";
    box.innerHTML = `<i class="fa-solid fa-circle-info"></i> Serial này không có trong hóa đơn bán nào của cửa hàng.`;
  } else {
    box.className = `wv-serial-check ${it.state === "expired" ? "expired" : it.state === "valid" ? "valid" : "none"}`;
    const d = (x) => new Date(x).toLocaleDateString("vi-VN");
    const st =
      it.state === "valid"
        ? `<b>Còn hạn BH</b> đến ${d(it.expires_at)} (còn ${it.days_left} ngày)`
        : it.state === "expired"
          ? `<b>Hết hạn BH</b> từ ${d(it.expires_at)}`
          : `Chưa rõ thời hạn BH`;
    box.innerHTML = `<i class="fa-solid fa-shield-halved"></i> ${escapeHtml(it.product_name)} – HĐ #${it.invoice_id} ngày ${d(it.sold_at)}, khách ${escapeHtml(it.customer_name || "lẻ")}. ${st}`;
    if (!$("wr-product").value) $("wr-product").value = it.product_name || "";
    if (!$("wr-cus-name").value && it.customer_name) $("wr-cus-name").value = it.customer_name;
    if (!$("wr-cus-phone").value && it.customer_phone) $("wr-cus-phone").value = it.customer_phone;
  }
  box.hidden = false;
}

async function changeStatus(sel, onReload, onFilter) {
  const w = findW(sel.dataset.id);
  const status = sel.value;
  try {
    const r = await updateWarrantyStatus(sel.dataset.id, status);
    if (!r || r.error) throw new Error(r?.error || "Lỗi cập nhật");
    if (w) {
      w.status = status;
      if (status === "Đã trả khách") w.return_date = new Date().toISOString();
    }
    onFilter();
    showCustomAlert(`${w?.ticket_code || "Phiếu"}: ${status}`, "success");
  } catch (err) {
    showCustomAlert(err.message, "error");
    onReload();
  }
}

let saving = false;
async function saveForm({ onReload, print }) {
  const form = $("wr-form");
  if (!form || saving) return;
  if (!form.reportValidity()) return;
  const id = $("wr-id")?.value;
  const data = {
    customer_name: $("wr-cus-name").value.trim(),
    customer_phone: $("wr-cus-phone").value.trim(),
    product_name: $("wr-product").value.trim(),
    serial_number: $("wr-serial").value.trim(),
    receive_date: $("wr-receive-date").value || null,
    return_date: $("wr-return-date").value || null,
    issue_description: $("wr-issue").value.trim(),
    note: $("wr-note").value.trim(),
    status: $("wr-status").value,
  };
  // Giữ nguyên giờ nhận cũ nếu không đổi ngày
  const old = id ? findW(id) : null;
  if (old && toDateInput(old.receive_date) === data.receive_date) delete data.receive_date;
  if (old && toDateInput(old.return_date) === (data.return_date || "")) delete data.return_date;
  // Vừa chuyển sang "Đã trả khách" mà không sửa ngày -> máy chủ ghi ngày trả = hôm nay
  if (old && old.status !== "Đã trả khách" && data.status === "Đã trả khách" && data.return_date === undefined)
    data.return_date = "";

  saving = true;
  try {
    let saved;
    if (id) {
      const r = await updateWarranty(id, data);
      saved = r?.data || { ...old, ...data };
      showCustomAlert("Đã lưu phiếu " + (saved.ticket_code || ""), "success");
    } else {
      const r = await createWarranty(data);
      if (!r || r.error) throw new Error(r?.error || "Lỗi tạo phiếu");
      saved = { ...data, id: r.id, ticket_code: r.ticket_code, receive_date: data.receive_date || new Date() };
      showCustomAlert("Đã tạo phiếu " + r.ticket_code, "success");
    }
    closeModalUI();
    await onReload();
    if (print) printWarrantyTicket(findW(saved.id) || saved);
  } catch (err) {
    showCustomAlert(err.message || "Lỗi lưu phiếu!", "error");
  } finally {
    saving = false;
  }
}

async function handleDelete(onReload) {
  const id = $("wr-id")?.value;
  const w = id && findW(id);
  if (!w) return;
  const ok = await showConfirm({
    title: "Xóa phiếu bảo hành?",
    message: `Phiếu ${w.ticket_code} của ${w.customer_name} sẽ bị xóa hẳn, không khôi phục được.`,
    confirmText: "Xóa phiếu",
    type: "danger",
  });
  if (!ok) return;
  try {
    await deleteWarranty(id);
    closeModalUI();
    showCustomAlert("Đã xóa phiếu " + w.ticket_code, "success");
    onReload();
  } catch (err) {
    showCustomAlert(err.message, "error");
  }
}

function handleCustomerSuggestClick(e) {
  const item = e.target.closest(".wr-suggest-item");
  if (item) {
    $("wr-cus-name").value = item.dataset.name;
    $("wr-cus-phone").value = item.dataset.phone;
  }
  if (item || !e.target.closest(".wr-autocomplete-wrapper")) {
    $("wr-cus-suggest")?.style.setProperty("display", "none", "important");
  }
}
