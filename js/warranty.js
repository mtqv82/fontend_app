import {
  fetchWarranties,
  createWarranty,
  updateWarrantyStatus,
} from "./api.js";
import { renderWarranties } from "./warranty/warranty-ui.js";
import { openWrModal, showCustomerSuggest } from "./warranty/warranty-modal.js";

let allWarranties = [];
let isWarrantyEventsAttached = false;

export function initWarrantyPage() {
  loadWarranties();
  if (!isWarrantyEventsAttached) {
    attachWarrantyEvents();
    isWarrantyEventsAttached = true;
  }
}

async function loadWarranties() {
  try {
    allWarranties = (await fetchWarranties()) || [];
  } catch (e) {
    allWarranties = [];
  } finally {
    filterWarranties();
  }
}

function filterWarranties() {
  const txt =
    document.getElementById("warranty-search")?.value.toLowerCase() || "";
  const tab =
    document.querySelector(".w-tab.active")?.getAttribute("data-status") ||
    "all";

  const f = allWarranties.filter((w) => {
    const s = tab === "all" || w.status === tab;
    const t =
      (w.customer_name || "").toLowerCase().includes(txt) ||
      (w.customer_phone || "").includes(txt) ||
      (w.product_name || "").toLowerCase().includes(txt) ||
      (w.serial_number || "").toLowerCase().includes(txt) ||
      (w.ticket_code || "").toLowerCase().includes(txt);
    return s && t;
  });

  // GỌI HÀM TỪ warranty-ui.js
  renderWarranties(f);
}

function attachWarrantyEvents() {
  document.addEventListener("click", (e) => {
    if (e.target.closest("#btn-add-warranty")) {
      e.preventDefault();
      openWrModal(null);
    }

    if (e.target.closest("#wr-btn-x") || e.target.closest("#wr-btn-cancel")) {
      e.preventDefault();
      const modal = document.getElementById("wr-main-modal");
      if (modal) modal.style.setProperty("display", "none", "important");
    }

    if (e.target.closest(".w-tab")) {
      const tab = e.target.closest(".w-tab");
      document
        .querySelectorAll(".w-tab")
        .forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      filterWarranties();
    }

    if (e.target.closest(".btn-edit-warranty")) {
      const btn = e.target.closest(".btn-edit-warranty");
      const id = btn.dataset.id;
      const w = allWarranties.find((x) => x.id == id);
      if (w) openWrModal(w);
    }

    if (e.target.id === "wr-cus-name") {
      showCustomerSuggest(e.target.value, allWarranties);
    }

    const suggestItem = e.target.closest(".wr-suggest-item");
    if (suggestItem) {
      document.getElementById("wr-cus-name").value = suggestItem.dataset.name;
      document.getElementById("wr-cus-phone").value = suggestItem.dataset.phone;
      const suggestBox = document.getElementById("wr-cus-suggest");
      if (suggestBox)
        suggestBox.style.setProperty("display", "none", "important");
    }

    if (!e.target.closest(".wr-autocomplete-wrapper")) {
      const suggestBox = document.getElementById("wr-cus-suggest");
      if (suggestBox)
        suggestBox.style.setProperty("display", "none", "important");
    }
  });

  document.addEventListener("input", (e) => {
    if (
      e.target.id === "warranty-hero-search" ||
      e.target.id === "warranty-search"
    ) {
      const hSearch = document.getElementById("warranty-hero-search");
      const qSearch = document.getElementById("warranty-search");
      if (e.target.id === "warranty-hero-search" && qSearch)
        qSearch.value = hSearch.value;
      else if (e.target.id === "warranty-search" && hSearch)
        hSearch.value = qSearch.value;
      filterWarranties();
    }

    if (e.target.id === "wr-cus-name") {
      showCustomerSuggest(e.target.value, allWarranties);
    }
  });

  document.addEventListener("submit", async (e) => {
    if (e.target.id === "wr-form") {
      e.preventDefault();
      const id = document.getElementById("wr-id")?.value;

      const data = {
        customer_name: document.getElementById("wr-cus-name")?.value,
        customer_phone: document.getElementById("wr-cus-phone")?.value,
        product_name: document.getElementById("wr-product")?.value,
        serial_number: document.getElementById("wr-serial")?.value,
        receive_date: document.getElementById("wr-receive-date")?.value || null,
        return_date: document.getElementById("wr-return-date")?.value || null,
        issue_description: document.getElementById("wr-issue")?.value,
        note: document.getElementById("wr-note")?.value,
        status: document.getElementById("wr-status")?.value,
      };

      try {
        if (id) await updateWarrantyStatus(id, data.status);
        else await createWarranty(data);

        const modal = document.getElementById("wr-main-modal");
        if (modal) modal.style.setProperty("display", "none", "important");
        loadWarranties();
      } catch (err) {
        alert("Lỗi lưu phiếu!");
      }
    }
  });
}
