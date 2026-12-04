import { fetchCategories } from "./api.js";
import { escapeHtml } from "./utils/utils.js";

export async function loadPosCategories() {
  const selectEl = document.getElementById("posCategoryFilter");
  if (!selectEl) return;

  const categories = await fetchCategories();

  const optionsHtml = categories
    .map((cat) => {
      const value = typeof cat === "object" ? cat.name : cat;
      const label = typeof cat === "object" ? cat.name : cat;
      return `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`;
    })
    .join("");

  selectEl.innerHTML =
    `<option value="">Tất cả danh mục</option>` + optionsHtml;
}
