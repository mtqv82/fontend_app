import { addCustomerApi } from "../api.js";
import { loadAndRenderCustomers } from "../customer.js";
import { showCustomAlert } from "../alert.js";

export async function loadCustomerModal() {
  try {
    const res = await fetch("./components/modal-customer-add.html");
    const html = await res.text();
    const div = document.createElement("div");
    div.innerHTML = html;
    document.body.appendChild(div); 

    initCustomerModalEvents();
  } catch (error) {
    console.error("Lỗi tải modal khách hàng:", error);
  }
}

function generateCustomerCode(customerType) {
  const prefix = customerType === "Đại lý" ? "DL" : "KH";
  
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = String(now.getFullYear()).slice(-2);
  const h = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  
  const randomPart = Math.floor(1000 + Math.random() * 9000);
  
  return `${prefix}-${d}${m}${y}-${h}${min}-${randomPart}`;
}

function initCustomerModalEvents() {
  const modal = document.getElementById("modal-add-customer");
  const btnClose = document.getElementById("btn-close-customer-modal");
  const btnCancel = document.getElementById("btn-cancel-customer");
  const form = document.getElementById("form-add-customer");
  
  const codeInput = document.getElementById("add-cus-code");
  const typeSelect = document.getElementById("add-cus-type");

  document.addEventListener("click", (e) => {
    if (e.target.closest("#btn-add-customer")) {
      modal.classList.add("active");
      
      if (codeInput) {
         codeInput.value = generateCustomerCode(typeSelect ? typeSelect.value : "Khách lẻ");
      }
      document.getElementById("add-cus-name").focus();
    }
  });

  if (typeSelect && codeInput) {
      typeSelect.addEventListener("change", () => {
          codeInput.value = generateCustomerCode(typeSelect.value);
      });
  }

  const closeModal = () => {
    modal.classList.remove("active");
    form.reset();
  };

  btnClose.addEventListener("click", closeModal);
  btnCancel.addEventListener("click", closeModal);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btnSave = document.getElementById("btn-save-customer");
    btnSave.disabled = true;
    btnSave.innerHTML =
      '<i class="fa-solid fa-spinner fa-spin"></i> Đang lưu...';

    const data = {
      customer_code: document.getElementById("add-cus-code").value.trim(),
      name: document.getElementById("add-cus-name").value.trim(),
      phone: document.getElementById("add-cus-phone").value.trim(),
      type: document.getElementById("add-cus-type").value,
      address: document.getElementById("add-cus-address").value.trim(),
      note: document.getElementById("add-cus-note").value.trim(),
    };

    const res = await addCustomerApi(data);

    if (res.success) {
      showCustomAlert("Thêm khách hàng thành công!", "success");
      closeModal();
      await loadAndRenderCustomers(); 
    } else {
      showCustomAlert(res.error, "error");
    }

    btnSave.disabled = false;
    btnSave.innerHTML = '<i class="fa-solid fa-save"></i> Lưu Khách Hàng';
  });
}