import {
  fetchWarrantiesAPI,
  updateTextAPI,
  uploadImageAPI,
  getWarrantyByIdAPI,
} from "./api.js";
import { startScanner, stopScanner } from "./scanner.js";
import { escapeHtml } from "../utils/utils.js";
import {
  handleFileInput,
  removeImage,
  clearSelectedFiles,
  getSelectedFiles,
} from "./images.js";
import { initMobileAuth } from "./auth.js";

let currentTicket = null;

function showToast(message, type = "success") {
  const toast = document.getElementById("toast-container");
  toast.className = type === "error" ? "error show" : "show";
  toast.innerHTML =
    type === "error"
      ? `<i class="fa-solid fa-circle-exclamation"></i> <span>${escapeHtml(message)}</span>`
      : `<i class="fa-solid fa-circle-check"></i> <span>${escapeHtml(message)}</span>`;
  setTimeout(() => {
    toast.classList.remove("show");
  }, 2500);
}

function fillTicketForm(ticket) {
  document.getElementById("detail-title").innerText = ticket.ticket_code;
  document.getElementById("tech-product").value = ticket.product_name || "";
  document.getElementById("tech-serial").value = ticket.serial_number || "";
  document.getElementById("tech-issue").value = ticket.issue_description || "";
  document.getElementById("tech-note").value = ticket.note || "";
}

async function loadTickets() {
  const container = document.getElementById("ticket-container");
  container.innerHTML =
    '<div style="text-align:center; padding: 40px; color:#64748b;"><i class="fa-solid fa-spinner fa-spin fa-2x"></i><p>Đang đồng bộ...</p></div>';

  try {
    let data = await fetchWarrantiesAPI();
    data = data.filter((w) => w.status !== "Đã trả khách").reverse();

    if (data.length === 0) {
      container.innerHTML =
        '<div style="text-align:center; padding: 60px 20px; color:#94a3b8;"><i class="fa-solid fa-box-open" style="font-size:48px; margin-bottom:16px;"></i><br>Không có phiếu nào!</div>';
      return;
    }

    container.innerHTML = data
      .map((w) => {
        let badgeClass = "status-moi";
        if (w.status === "Đang xử lý" || w.status === "Đang sửa chữa")
          badgeClass = "status-xu-ly";
        else if (w.status === "Đã xong") badgeClass = "status-da-xong";

        return `
        <div class="ticket-card" onclick="openTicket(${escapeHtml(JSON.stringify(w))})">
          <div class="tc-header">
            <h3>${escapeHtml(w.ticket_code)}</h3>
            <span class="badge-status ${badgeClass}">${escapeHtml(w.status || "Mới")}</span>
          </div>
          <div class="tc-body">
            <p><i class="fa-solid fa-user"></i> <b>${escapeHtml(w.customer_name || "Khách lẻ")}</b></p>
            <p><i class="fa-solid fa-laptop"></i> ${escapeHtml(w.product_name || "---")}</p>
            <p><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(w.issue_description || "---")}</p>
          </div>
        </div>`;
      })
      .join("");
  } catch (err) {
    container.innerHTML = `<div style="color:#ef4444; text-align:center; padding:40px;"><i class="fa-solid fa-wifi" style="font-size:32px; margin-bottom:12px;"></i><br>Mất kết nối PC!</div>`;
  }
}

async function openTicket(ticketObj) {
  currentTicket = ticketObj;
  document.getElementById("view-list").style.display = "none";
  document.getElementById("view-detail").style.display = "block";
  window.scrollTo(0, 0);

  fillTicketForm(ticketObj);
  clearSelectedFiles();

  try {
    const detailData = await getWarrantyByIdAPI(ticketObj.id);
    if (detailData) {
      currentTicket = detailData;
      fillTicketForm(detailData);
    }
  } catch (err) {
    console.error(err);
    showToast("Không thể tải dữ liệu chi tiết mới nhất từ PC", "error");
  }
}

function backToList() {
  document.getElementById("view-detail").style.display = "none";
  document.getElementById("view-list").style.display = "block";
  currentTicket = null;
  loadTickets();
}

function handleScanOpen() {
  startScanner((text) => {
    document.getElementById("tech-serial").value = text;
    stopScanner();
    showToast("Đã quét mã thành công!");
  });
}

async function submitTicket() {
  const btnSubmit = document.getElementById("btn-submit");
  btnSubmit.disabled = true;
  btnSubmit.innerHTML =
    '<i class="fa-solid fa-spinner fa-spin"></i> Đang đồng bộ...';

  try {
    const payload = {
      product_name: document.getElementById("tech-product").value,
      serial_number: document.getElementById("tech-serial").value,
      issue_description: document.getElementById("tech-issue").value,
      note: document.getElementById("tech-note").value,
      status: currentTicket.status,
    };
    await updateTextAPI(currentTicket.id, payload);

    const files = getSelectedFiles();
    for (let i = 0; i < files.length; i++) {
      await uploadImageAPI(currentTicket.ticket_code, files[i]);
    }

    showToast("Đã lưu Thông tin & Hình ảnh!");
    setTimeout(() => {
      backToList();
      btnSubmit.disabled = false;
      btnSubmit.innerHTML =
        '<i class="fa-solid fa-paper-plane"></i> Lưu Thông tin & Gửi Ảnh';
    }, 1500);
  } catch (err) {
    showToast(err.message, "error");
    btnSubmit.disabled = false;
    btnSubmit.innerHTML =
      '<i class="fa-solid fa-paper-plane"></i> Lưu Thông tin & Gửi Ảnh';
  }
}

document
  .getElementById("file-input")
  .addEventListener("change", handleFileInput);

window.openTicket = openTicket;
window.backToList = backToList;
window.removeImage = removeImage;
window.submitTicket = submitTicket;
window.loadTickets = loadTickets;
window.startScanner = handleScanOpen;
window.stopScanner = stopScanner;

initMobileAuth();
loadTickets();
