import { BASE_URL } from "./api/config.js";
import {
  fetchWarranties,
  createWarranty,
  updateWarrantyStatus,
} from "./api.js";
import { renderWarranties } from "./../js/warranty/warranty-ui.js";
import {
  openWrModal,
  showCustomerSuggest,
} from "./../js/warranty/warranty-modal.js";

import {
  allWarranties,
  setWarranties,
  parseImageList,
} from "./../js/warranty/warranty-core.js";
import {
  renderWarrantyGallery,
  openImageLightbox,
} from "./../js/warranty/warranty-render.js";

let isWarrantyEventsAttached = false;

export function initWarrantyPage() {
  loadWarranties();
  if (!isWarrantyEventsAttached) {
    attachClickEvents();
    attachInputEvents();
    attachSubmitEvents();
    initWarrantySocket();
    isWarrantyEventsAttached = true;
  }
}

async function loadWarranties() {
  try {
    const data = await fetchWarranties();
    setWarranties(data);
  } catch (e) {
    setWarranties([]);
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

  renderWarranties(f);
}

function initWarrantySocket() {
  if (typeof window.io === "undefined") return;

  const socket = window.io(BASE_URL);

  socket.on("new-warranty-image", (data) => {
    if (!data || !data.ticket_code) return;

    const target = allWarranties.find(
      (w) => w.ticket_code === data.ticket_code,
    );
    if (target) {
      const imgs = parseImageList(target.image_urls);
      const fileName = data.image_url.split("/").pop();
      if (!imgs.includes(fileName)) {
        imgs.push(fileName);
        target.image_urls = imgs;
      }
      filterWarranties();
    }

    const currentTicket = document.getElementById(
      "wr-ticket-code-hidden",
    )?.value;
    if (currentTicket && currentTicket === data.ticket_code) {
      const updated = allWarranties.find(
        (w) => w.ticket_code === data.ticket_code,
      );
      renderWarrantyGallery(updated ? updated.image_urls : [data.image_url]);
    }
  });

  socket.on("update-warranty-info", (updatedTicket) => {
    if (!updatedTicket || !updatedTicket.ticket_code) return;

    const index = allWarranties.findIndex(
      (w) => w.ticket_code === updatedTicket.ticket_code,
    );

    if (index !== -1) {
      allWarranties[index] = { ...allWarranties[index], ...updatedTicket };
      filterWarranties();

      const currentTicketCode = document.getElementById(
        "wr-ticket-code-hidden",
      )?.value;
      if (currentTicketCode === updatedTicket.ticket_code) {
        const nameEl = document.getElementById("wr-cus-name");
        const phoneEl = document.getElementById("wr-cus-phone");
        const statusEl = document.getElementById("wr-status");

        if (nameEl) nameEl.value = updatedTicket.customer_name || "";
        if (phoneEl) phoneEl.value = updatedTicket.customer_phone || "";
        if (statusEl) statusEl.value = updatedTicket.status || "receiving";
      }
    } else {
      allWarranties.unshift(updatedTicket);
      filterWarranties();
    }
  });
}

function attachClickEvents() {
  document.addEventListener("click", (e) => {
    if (e.target.closest("#btn-add-warranty")) {
      e.preventDefault();
      openWrModal(null);
      resetModalUI();
    }

    if (e.target.closest("#wr-btn-x") || e.target.closest("#wr-btn-cancel")) {
      e.preventDefault();
      closeModalUI();
    }

    if (e.target.closest("#wr-btn-qr")) {
      e.preventDefault();
      toggleQRContainer();
    }

    if (e.target.closest(".w-tab")) {
      handleTabSwitch(e.target.closest(".w-tab"));
    }

    if (e.target.closest(".btn-view-warranty-images")) {
      handleViewImages(
        e.target.closest(".btn-view-warranty-images").dataset.id,
      );
    }

    if (e.target.id === "wr-lightbox-close" || e.target.id === "wr-lightbox") {
      closeLightbox();
    }

    if (e.target.closest(".btn-edit-warranty")) {
      handleEditWarranty(e.target.closest(".btn-edit-warranty").dataset.id);
    }

    if (e.target.id === "wr-cus-name") {
      showCustomerSuggest(e.target.value, allWarranties);
    }

    handleCustomerSuggestClick(e);
  });
}

function attachInputEvents() {
  document.addEventListener("input", (e) => {
    if (
      e.target.id === "warranty-hero-search" ||
      e.target.id === "warranty-search"
    ) {
      syncSearchInputs(e.target.id);
      filterWarranties();
    }

    if (e.target.id === "wr-cus-name") {
      showCustomerSuggest(e.target.value, allWarranties);
    }
  });
}

function attachSubmitEvents() {
  document.addEventListener("submit", async (e) => {
    if (e.target.id === "wr-form") {
      e.preventDefault();
      await handleFormSubmit();
    }
  });
}

// --- CÁC HÀM TIỆN ÍCH HỖ TRỢ XỬ LÝ SỰ KIỆN (Helper Functions) ---

function resetModalUI() {
  const headerCode = document.getElementById("wr-header-ticket-code");
  const hiddenCode = document.getElementById("wr-ticket-code-hidden");
  const qrContainer = document.getElementById("wr-qr-container");

  if (headerCode) headerCode.innerText = "";
  if (hiddenCode) hiddenCode.value = "";
  if (qrContainer) qrContainer.style.display = "none";
  renderWarrantyGallery([]);
}

function closeModalUI() {
  const modal = document.getElementById("wr-main-modal");
  const qrContainer = document.getElementById("wr-qr-container");
  if (modal) modal.style.setProperty("display", "none", "important");
  if (qrContainer) qrContainer.style.display = "none";
}

function toggleQRContainer() {
  const qrContainer = document.getElementById("wr-qr-container");
  if (qrContainer) {
    const isHidden =
      qrContainer.style.display === "none" || qrContainer.style.display === "";
    qrContainer.style.display = isHidden ? "block" : "none";
  }
}

function handleTabSwitch(tab) {
  document
    .querySelectorAll(".w-tab")
    .forEach((t) => t.classList.remove("active"));
  tab.classList.add("active");
  filterWarranties();
}

function handleViewImages(id) {
  const w = allWarranties.find((x) => x.id == id);
  if (w) openImageLightbox(w.image_urls);
}

function closeLightbox() {
  const lightbox = document.getElementById("wr-lightbox");
  if (lightbox) lightbox.style.display = "none";
}

function handleEditWarranty(id) {
  const w = allWarranties.find((x) => x.id == id);
  if (w) {
    openWrModal(w);
    const headerCode = document.getElementById("wr-header-ticket-code");
    const hiddenCode = document.getElementById("wr-ticket-code-hidden");
    const qrContainer = document.getElementById("wr-qr-container");

    if (headerCode) headerCode.innerText = w.ticket_code || "";
    if (hiddenCode) hiddenCode.value = w.ticket_code || "";
    if (qrContainer) qrContainer.style.display = "none";
    renderWarrantyGallery(w.image_urls);
  }
}

function handleCustomerSuggestClick(e) {
  const suggestItem = e.target.closest(".wr-suggest-item");
  if (suggestItem) {
    const nameEl = document.getElementById("wr-cus-name");
    const phoneEl = document.getElementById("wr-cus-phone");
    if (nameEl) nameEl.value = suggestItem.dataset.name;
    if (phoneEl) phoneEl.value = suggestItem.dataset.phone;
    const suggestBox = document.getElementById("wr-cus-suggest");
    if (suggestBox)
      suggestBox.style.setProperty("display", "none", "important");
  }

  if (!e.target.closest(".wr-autocomplete-wrapper")) {
    const suggestBox = document.getElementById("wr-cus-suggest");
    if (suggestBox)
      suggestBox.style.setProperty("display", "none", "important");
  }
}

function syncSearchInputs(targetId) {
  const hSearch = document.getElementById("warranty-hero-search");
  const qSearch = document.getElementById("warranty-search");
  if (targetId === "warranty-hero-search" && qSearch)
    qSearch.value = hSearch.value;
  else if (targetId === "warranty-search" && hSearch)
    hSearch.value = qSearch.value;
}

async function handleFormSubmit() {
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

    closeModalUI();
    loadWarranties();
  } catch (err) {
    alert("Lỗi lưu phiếu!");
  }
}
