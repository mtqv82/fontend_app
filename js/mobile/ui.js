// Thành phần giao diện dùng chung của app điện thoại: thông báo, hộp xác nhận, xem ảnh to.
import { escapeHtml } from "../utils/utils.js";

// ---------- Thông báo ----------
let toastTimer = null;
const TOAST_ICON = { ok: "fa-circle-check", err: "fa-circle-exclamation", info: "fa-circle-info" };
export function showToast(message, type = "ok", ms = 2600) {
  const el = document.getElementById("toast");
  el.className = `m-toast ${type} show`;
  el.innerHTML = `<i class="fa-solid ${TOAST_ICON[type] || TOAST_ICON.ok}"></i><span>${escapeHtml(message)}</span>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}

// ---------- Hộp xác nhận (trượt từ dưới lên) ----------
/** @returns {Promise<boolean>} true = bấm nút chính */
export function askConfirm({ title, text = "", yes = "Đồng ý", no = "Hủy" }) {
  const sheet = document.getElementById("sheet");
  document.getElementById("sheet-title").textContent = title;
  document.getElementById("sheet-text").textContent = text;
  const yesBtn = document.getElementById("sheet-yes");
  const noBtn = document.getElementById("sheet-no");
  yesBtn.textContent = yes;
  noBtn.textContent = no;
  sheet.hidden = false;
  noBtn.focus();
  return new Promise((resolve) => {
    const close = (v) => {
      sheet.hidden = true;
      yesBtn.onclick = noBtn.onclick = sheet.onclick = null;
      resolve(v);
    };
    yesBtn.onclick = () => close(true);
    noBtn.onclick = () => close(false);
    sheet.onclick = (e) => e.target === sheet && close(false);
  });
}

// ---------- Xem ảnh to: vuốt trái/phải để chuyển ----------
let images = [];
let index = 0;
export function openViewer(list, start = 0) {
  images = list || [];
  if (!images.length) return;
  index = Math.max(0, Math.min(start, images.length - 1));
  document.getElementById("viewer").hidden = false;
  showImage();
}
function showImage() {
  document.getElementById("viewer-img").src = images[index];
  document.getElementById("viewer-count").textContent = `${index + 1} / ${images.length}`;
  const many = images.length > 1;
  document.getElementById("btn-viewer-prev").hidden = !many;
  document.getElementById("btn-viewer-next").hidden = !many;
}
const step = (d) => {
  index = (index + d + images.length) % images.length;
  showImage();
};
export const viewerOpen = () => !document.getElementById("viewer").hidden;
export function closeViewer() {
  document.getElementById("viewer").hidden = true;
  document.getElementById("viewer-img").removeAttribute("src");
}

/** requestClose: cách đóng khi bấm X (app dùng history.back() để nút Back điện thoại cũng đóng được) */
export function initViewer({ requestClose = closeViewer } = {}) {
  const v = document.getElementById("viewer");
  document.getElementById("btn-viewer-close").addEventListener("click", () => requestClose());
  document.getElementById("btn-viewer-prev").addEventListener("click", () => step(-1));
  document.getElementById("btn-viewer-next").addEventListener("click", () => step(1));
  let x0 = null;
  v.addEventListener("touchstart", (e) => (x0 = e.touches.length === 1 ? e.touches[0].clientX : null), { passive: true });
  v.addEventListener("touchend", (e) => {
    if (x0 === null || images.length < 2) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
  });
}

// ---------- Gọi / nhắn khách ngay trên thẻ phiếu ----------
const phoneOf = (p) => String(p || "").replace(/[^\d+]/g, "");
/** Hai nút tròn Gọi / Nhắn tin (rỗng nếu phiếu không có SĐT). Bấm được xử lý bởi handleContactClick */
export function contactBtns(phone) {
  const n = phoneOf(phone);
  if (n.length < 6) return "";
  return `<span class="mt-acts"><span class="mt-act call" role="button" tabindex="0" data-tel="${escapeHtml(n)}" aria-label="Gọi khách"><i class="fa-solid fa-phone"></i></span><span class="mt-act sms" role="button" tabindex="0" data-sms="${escapeHtml(n)}" aria-label="Nhắn tin cho khách"><i class="fa-solid fa-comment-sms"></i></span></span>`;
}
/** Gọi trong sự kiện click của danh sách: bấm nút gọi / nhắn thì làm luôn, không mở phiếu. Trả true nếu đã xử lý */
export function handleContactClick(e) {
  const b = e.target.closest("[data-tel], [data-sms]");
  if (!b) return false;
  e.preventDefault();
  e.stopPropagation();
  location.href = b.dataset.tel ? `tel:${b.dataset.tel}` : `sms:${b.dataset.sms}`;
  return true;
}
/** Khối nút Gọi / Nhắn tin to ở trang chi tiết */
export function contactBar(phone) {
  const n = phoneOf(phone);
  if (n.length < 6) return "";
  const a = escapeHtml(n);
  return `<div class="m-actions"><a class="m-act call" href="tel:${a}"><i class="fa-solid fa-phone"></i> Gọi khách</a><a class="m-act" href="sms:${a}"><i class="fa-solid fa-comment-sms"></i> Nhắn tin</a></div>`;
}
