import { addProductApi } from "../api.js";
import { showCustomAlert } from "../alert.js";
import { loadAndRenderTable, getAllCategories } from "../product.js";
import { initPosPage } from "../pos.js";
import { refreshSupplierList } from "../products/product-filter.js";

export async function loadAddProductModal() {
  try {
    const response = await fetch("./components/modal-add.html");
    const html = await response.text();
    document.getElementById("modal-container").innerHTML = html;
    initAddProductModal();
  } catch (error) {
    console.error("Lỗi khi tải Modal Thêm SP:", error);
  }
}

function generateSKU(categoryName) {
  const allCategories = getAllCategories();
  const cat = allCategories.find((c) => c.name === categoryName);
  const prefix = cat ? cat.prefix : "SP";

  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = String(now.getFullYear()).slice(-2);
  const h = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');

  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();

  return `${prefix}-${d}${m}${y}-${h}${min}-${randomPart}`;
}
// Bảo hành mặc định theo tình trạng hàng
export const WARRANTY_BY_CONDITION = {
  "Mới 100%": "24 Tháng",
  "Like New 99%": "12 Tháng",
  "Hàng Cũ (2nd)": "1 Tháng",
};

const normWarranty = (s) => String(s || "").toLowerCase().replace(/\s+/g, "");

// Nút chọn tình trạng + chip bảo hành: đổi tình trạng -> bảo hành tự đổi theo
function initConditionWarranty() {
  const picker = document.getElementById("add-condition-picker");
  const condInput = document.getElementById("add-condition");
  const chips = document.getElementById("add-warranty-chips");
  const wInput = document.getElementById("add-warranty");
  const hint = document.getElementById("add-warranty-hint");

  const syncChips = () => {
    const v = normWarranty(wInput?.value);
    chips?.querySelectorAll("button").forEach((b) => b.classList.toggle("active", normWarranty(b.dataset.value) === v));
  };
  const setWarranty = (v) => {
    if (!wInput) return;
    wInput.value = v;
    syncChips();
  };
  const setCondition = (value) => {
    if (condInput) condInput.value = value;
    picker?.querySelectorAll(".cond-opt").forEach((b) => b.classList.toggle("active", b.dataset.value === value));
    setWarranty(WARRANTY_BY_CONDITION[value] || "");
    if (hint) {
      hint.classList.add("flash");
      setTimeout(() => hint.classList.remove("flash"), 600);
    }
  };

  picker?.addEventListener("click", (e) => {
    const b = e.target.closest(".cond-opt");
    if (b) setCondition(b.dataset.value);
  });
  chips?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-value]");
    if (b) setWarranty(b.dataset.value);
  });
  wInput?.addEventListener("input", syncChips);

  return { setCondition };
}

function initAddProductModal() {
  const modal = document.getElementById("modal-add-product");
  const btnOpenModal = document.getElementById("btn-add-product");
  const btnCloseModal = document.getElementById("btn-close-modal");
  const btnCancelModal = document.getElementById("btn-cancel-modal");
  const btnSubmitAdd = document.getElementById("btn-submit-add");
  const form = document.getElementById("form-add-product");

  const skuInput = document.getElementById("add-sku");
  const categorySelect = document.getElementById("add-category");

  const { setCondition } = initConditionWarranty();

  if (btnOpenModal) {
    btnOpenModal.addEventListener("click", () => {
      form.reset();
      setCondition("Mới 100%");
      if (categorySelect) skuInput.value = generateSKU(categorySelect.value);
      modal.classList.add("active");
    });
  }

  if (categorySelect) {
    categorySelect.addEventListener("change", () => {
      skuInput.value = generateSKU(categorySelect.value);
    });
  }

  const closeModal = () => modal.classList.remove("active");
  if (btnCloseModal) btnCloseModal.addEventListener("click", closeModal);
  if (btnCancelModal) btnCancelModal.addEventListener("click", closeModal);

  if (btnSubmitAdd) {
    btnSubmitAdd.addEventListener("click", async () => {
      if (btnSubmitAdd.disabled) return;
      const snRaw = document.getElementById("add-sn").value.trim();
      const snList = snRaw
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter((s) => s !== "");

      let stockCount =
        parseInt(document.getElementById("add-stock").value) || 0;
      if (snList.length > 0) stockCount = snList.length;

      const newProduct = {
        sku: skuInput.value.trim(),
        name: document.getElementById("add-name").value.trim(),
        serial_numbers: snList,
        category: categorySelect ? categorySelect.value : "",
        brand: document.getElementById("add-brand").value.trim(),
        supplier: document.getElementById("add-supplier")?.value.trim() || "",
        condition: document.getElementById("add-condition").value,
        stock: stockCount,
        costPrice: document.getElementById("add-cost").value.trim(),
        dealerPrice: document.getElementById("add-dealer").value.trim(),
        retailPrice: document.getElementById("add-retail").value.trim(),
        warranty: document.getElementById("add-warranty").value.trim(),
        note: document.getElementById("add-note").value.trim(),
      };

      if (!newProduct.sku || !newProduct.name || !newProduct.retailPrice) {
        showCustomAlert(
          "Vui lòng nhập đầy đủ Mã SKU, Tên sản phẩm và Giá lẻ!",
          "warning",
        );
        return;
      }

      // Khoá nút trong lúc chờ máy chủ: bấm 2 lần sẽ gửi trùng SKU -> lỗi Duplicate entry
      btnSubmitAdd.disabled = true;
      let success;
      try {
        success = await addProductApi(newProduct);
      } finally {
        btnSubmitAdd.disabled = false;
      }
      if (success) {
        closeModal();
        loadAndRenderTable();
        refreshSupplierList();
        initPosPage();
        showCustomAlert("Đã lưu sản phẩm mới thành công!", "success");
      } else {
        showCustomAlert("Có lỗi xảy ra khi thêm sản phẩm!", "error");
      }
    });
  }
}
