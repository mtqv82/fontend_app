import { escapeHtml } from "../utils/utils.js";
import { fetchCategories, fetchBrands } from "../api.js";
import { allProducts } from "../product.js";
import { renderTableData } from "./product-ui.js";

export let allCategories = [];
export let allBrands = [];

export async function loadCategoriesAndTabs() {
  allCategories = await fetchCategories();
  allBrands = await fetchBrands();

  const tabsContainer = document.querySelector(".category-tabs");
  if (tabsContainer) {
    tabsContainer.innerHTML =
      '<button class="tab-btn active" data-cat="all">Tất cả</button>';
    allCategories.forEach(
      (c) =>
        (tabsContainer.innerHTML += `<button class="tab-btn" data-cat="${escapeHtml(c.name)}">${escapeHtml(c.name)}</button>`),
    );
  }

  const categorySelect = document.getElementById("add-category");
  if (categorySelect) {
    categorySelect.innerHTML = "";
    allCategories.forEach(
      (c) =>
        (categorySelect.innerHTML += `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`),
    );
  }

  setupAutocomplete("brand-filter", "brand-list-filter", allBrands);
  setupAutocomplete("add-brand", "brand-list-add", allBrands);
}

function setupAutocomplete(inputId, listId, dataArray) {
  const input = document.getElementById(inputId);
  const list = document.getElementById(listId);
  if (!input || !list) return;

  const renderList = (filterText) => {
    list.innerHTML = "";
    
    // BƯỚC 1: Lọc dữ liệu theo chữ gõ vào (giữ nguyên của bạn)
    const filtered = dataArray.filter((item) =>
      item.name.toLowerCase().includes(filterText.toLowerCase()),
    );

    if (filtered.length === 0) {
      list.style.display = "none";
      return;
    }

    // ==========================================
    // FIX LỖI NHÂN BẢN: XÓA CÁC THƯƠNG HIỆU TRÙNG NHAU TRONG MẢNG
    // ==========================================
    // BƯỚC 2: Dùng Map để nhóm lại, chỉ lấy những tên thương hiệu duy nhất (Unique)
    const uniqueBrands = [];
    const map = new Map();
    for (const item of filtered) {
        if(!map.has(item.name)){
            map.set(item.name, true);    
            uniqueBrands.push(item);  
        }
    }

    uniqueBrands.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item.name;

      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        input.value = item.name;
        list.style.display = "none";
        input.dispatchEvent(new Event("input"));
      });

      list.appendChild(li);
    });
    list.style.display = "block";
  };

  input.addEventListener("focus", () => renderList(input.value));
  input.addEventListener("input", () => renderList(input.value));

  input.addEventListener("blur", () => {
    setTimeout(() => {
      list.style.display = "none";
    }, 150);
  });
}

export function initFilters() {
  const searchInput = document.getElementById("search-inventory");
  const brandInput = document.getElementById("brand-filter");
  const tabsContainer = document.querySelector(".category-tabs");

  let currentCategory = "all";

  const filterProducts = () => {
    const searchText = searchInput
      ? searchInput.value.toLowerCase().trim()
      : "";
    const selectedBrand = brandInput
      ? brandInput.value.toLowerCase().trim()
      : "";

    const filtered = allProducts.filter((p) => {
      // 1. Chuẩn hóa chuỗi Category (Fix lỗi "RAM" khác "Ram" hoặc dư khoảng trắng)
      const safeCategory = (p.category || "").toString().trim().toLowerCase();
      const targetCategory = (currentCategory || "all").toString().trim().toLowerCase();
      const matchCategory = 
        targetCategory === "all" || safeCategory === targetCategory;

      // 2. Chống lỗi Null cho Brand
      const safeBrand = (p.brand || "").toString().trim().toLowerCase();
      const matchBrand = 
        selectedBrand === "" || safeBrand.includes(selectedBrand);

      // 3. Chống lỗi Null cho Tên và SKU (Ngăn sập hàm filter)
      const safeName = (p.name || "").toString().toLowerCase();
      const safeSku = (p.sku || "").toString().toLowerCase();
      const matchSearch = 
        safeName.includes(searchText) || safeSku.includes(searchText);

      return matchCategory && matchBrand && matchSearch;
    });

    renderTableData(filtered);
  };

  if (searchInput) searchInput.addEventListener("input", filterProducts);
  if (brandInput) brandInput.addEventListener("input", filterProducts);

  if (tabsContainer) {
    tabsContainer.addEventListener("click", (e) => {
      // Dùng closest() để lỡ bấm trúng chữ hoặc icon bên trong nút vẫn ăn sự kiện
      const tabBtn = e.target.closest(".tab-btn");
      if (tabBtn) {
        document
          .querySelectorAll(".tab-btn")
          .forEach((t) => t.classList.remove("active"));
        tabBtn.classList.add("active");

        currentCategory = tabBtn.getAttribute("data-cat");
        filterProducts();
      }
    });
  }
}