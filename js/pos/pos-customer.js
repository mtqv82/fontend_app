import { escapeHtml, fmtMoney } from "../utils/utils.js";
import { fetchCustomers } from "../api.js";
import { openPayDebtModal } from "./pos-debt-pay.js";

let posCustomers = [];
let selected = null; // khách đã có trong danh bạ (chọn từ gợi ý hoặc gõ đúng SĐT)

/** Khách đang chọn ở quầy (có id, total_debt) hoặc null */
export const getSelectedCustomer = () => selected;

const norm = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();

export function initCustomerSuggest(initialCustomers) {
  posCustomers = Array.isArray(initialCustomers) ? initialCustomers.filter((c) => c.customer_code !== "KH-LE") : [];

  const nameInput = document.getElementById("pos-cus-name");
  const phoneInput = document.getElementById("pos-cus-phone");
  const addressInput = document.getElementById("pos-cus-address");
  const typeSelect = document.getElementById("pos-cus-type");
  const debtBox = document.getElementById("pos-cus-debt");
  if (!nameInput || !phoneInput) return;

  const renderDebt = () => {
    if (!debtBox) return;
    const debt = Number(selected?.total_debt) || 0;
    if (!selected) {
      debtBox.hidden = true;
      return;
    }
    debtBox.hidden = false;
    debtBox.className = "qp-cus-debt " + (debt > 0 ? "has-debt" : "ok");
    debtBox.innerHTML =
      debt > 0
        ? `<i class="fa-solid fa-triangle-exclamation"></i>
           <span>Khách đang nợ <b>${fmtMoney(debt)} ₫</b></span>
           <button type="button" class="qp-btn qp-btn-sm qp-btn-danger" id="pos-cus-pay"><i class="fa-solid fa-hand-holding-dollar"></i> Thu nợ</button>`
        : `<i class="fa-solid fa-circle-check"></i><span>Khách quen · ${Number(selected.order_count) || 0} đơn · không nợ</span>`;
    window.dispatchEvent(new Event("posCustomerChanged"));
  };

  const select = (c) => {
    selected = c;
    if (c) {
      nameInput.value = c.name || "";
      phoneInput.value = c.phone || "";
      if (addressInput && c.address) addressInput.value = c.address;
      if (typeSelect && c.type && [...typeSelect.options].some((o) => o.value === c.type) && typeSelect.value !== c.type) {
        typeSelect.value = c.type;
        typeSelect.dispatchEvent(new Event("change"));
      }
    }
    renderDebt();
  };

  debtBox?.addEventListener("click", async (e) => {
    if (!e.target.closest("#pos-cus-pay") || !selected) return;
    const receipt = await openPayDebtModal({ customerId: selected.id });
    if (receipt) {
      selected = { ...selected, total_debt: receipt.debt_after };
      renderDebt();
    }
  });

  window.addEventListener("refreshCustomers", async () => {
    const list = await fetchCustomers();
    posCustomers = (list || []).filter((c) => c.customer_code !== "KH-LE");
    if (selected) {
      selected = posCustomers.find((c) => c.id === selected.id) || selected;
      renderDebt();
    }
  });
  window.addEventListener("posOrderReset", () => {
    selected = null;
    renderDebt();
  });

  const makeSuggest = (input, type) => {
    input.parentNode.querySelector(".qp-suggest")?.remove();
    const ul = document.createElement("ul");
    ul.className = "qp-suggest";
    ul.hidden = true;
    input.parentNode.appendChild(ul);
    let active = -1;
    let matches = [];

    const draw = () => {
      ul.innerHTML = matches
        .map(
          (c, i) => `<li data-id="${c.id}" class="${i === active ? "active" : ""}">
            <div><b>${escapeHtml(c.name || "Chưa có tên")}</b> ${c.type === "Khách thợ" ? `<span class="qp-tag">Thợ</span>` : ""}</div>
            <small>${escapeHtml(c.phone || "Không SĐT")}${c.address ? " · " + escapeHtml(c.address) : ""}</small>
            ${Number(c.total_debt) > 0 ? `<em>Nợ ${fmtMoney(c.total_debt)} ₫</em>` : ""}
          </li>`,
        )
        .join("");
      ul.hidden = !matches.length;
    };

    input.addEventListener("input", () => {
      // Sửa tay thì bỏ khách đã chọn (trừ khi gõ đúng SĐT của 1 khách)
      if (selected && (type === "phone" ? input.value.trim() !== (selected.phone || "") : input.value.trim() !== (selected.name || ""))) {
        selected = null;
        renderDebt();
      }
      const v = type === "phone" ? input.value.replace(/\D/g, "") : norm(input.value);
      if (!v) {
        matches = [];
        return draw();
      }
      if (type === "phone") {
        const exact = posCustomers.find((c) => (c.phone || "").replace(/\D/g, "") === v);
        if (exact) {
          if (!selected) select(exact);
          matches = [];
          return draw();
        }
      }
      matches = posCustomers
        .filter((c) => (type === "phone" ? (c.phone || "").replace(/\D/g, "").includes(v) : norm(c.name).includes(v)))
        .slice(0, 8);
      active = -1;
      draw();
    });
    input.addEventListener("keydown", (e) => {
      if (ul.hidden) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        active = (active + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
        draw();
      } else if (e.key === "Enter" && active >= 0) {
        e.preventDefault();
        select(matches[active]);
        ul.hidden = true;
      } else if (e.key === "Escape") ul.hidden = true;
    });
    ul.addEventListener("mousedown", (e) => {
      const li = e.target.closest("li");
      if (!li) return;
      e.preventDefault();
      select(posCustomers.find((c) => c.id == li.dataset.id));
      ul.hidden = true;
    });
    input.addEventListener("blur", () => setTimeout(() => (ul.hidden = true), 120));
  };

  makeSuggest(nameInput, "name");
  makeSuggest(phoneInput, "phone");
}
