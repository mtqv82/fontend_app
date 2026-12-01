import { allWarranties } from "./warranty-core.js";
import { openWrModal, showCustomerSuggest } from "./warranty-modal.js";
import { renderWarrantyGallery, openImageLightbox } from "./warranty-render.js";

export function initWarrantyEvents({
  onFilter,
  onReload,
  createWarranty,
  updateWarrantyStatus,
}) {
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
      handleTabSwitch(e.target.closest(".w-tab"), onFilter);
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

  document.addEventListener("input", (e) => {
    if (
      e.target.id === "warranty-hero-search" ||
      e.target.id === "warranty-search"
    ) {
      syncSearchInputs(e.target.id);
      onFilter();
    }

    if (e.target.id === "wr-cus-name") {
      showCustomerSuggest(e.target.value, allWarranties);
    }
  });

  document.addEventListener("submit", async (e) => {
    if (e.target.id === "wr-form") {
      e.preventDefault();
      await handleFormSubmit({
        onReload,
        createWarranty,
        updateWarrantyStatus,
      });
    }
  });
}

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

function handleTabSwitch(tab, onFilter) {
  document
    .querySelectorAll(".w-tab")
    .forEach((t) => t.classList.remove("active"));
  tab.classList.add("active");
  onFilter();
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
  if (!w) return;

  openWrModal(w);
  const headerCode = document.getElementById("wr-header-ticket-code");
  const hiddenCode = document.getElementById("wr-ticket-code-hidden");
  const qrContainer = document.getElementById("wr-qr-container");

  if (headerCode) headerCode.innerText = w.ticket_code || "";
  if (hiddenCode) hiddenCode.value = w.ticket_code || "";
  if (qrContainer) qrContainer.style.display = "none";
  renderWarrantyGallery(w.image_urls);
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

async function handleFormSubmit({
  onReload,
  createWarranty,
  updateWarrantyStatus,
}) {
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
    onReload();
  } catch (err) {
    alert("Lỗi lưu phiếu!");
  }
}
