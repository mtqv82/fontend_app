import { BASE_URL } from "./../js/api/config.js"; // Nhớ trỏ lại đường dẫn cho đúng vị trí file config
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
    initWarrantySocket();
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

  renderWarranties(f);
}

function parseImageList(imageUrls) {
  if (!imageUrls) return [];
  if (Array.isArray(imageUrls)) return imageUrls;
  try {
    const parsed = JSON.parse(imageUrls);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function renderWarrantyGallery(imageUrls) {
  const gallery = document.getElementById("wr-image-gallery");
  if (!gallery) return;

  const images = parseImageList(imageUrls);

  if (images.length === 0) {
    gallery.innerHTML = `
      <div style="grid-column: span 2; text-align: center; color: #94a3b8; font-size: 13px; margin-top: 20px; font-style: italic;">
        Chưa có hình ảnh nào.<br>Dùng điện thoại quét QR để chụp ảnh.
      </div>
    `;
    return;
  }

  gallery.innerHTML = images
    .map((img) => {
      const src = img.startsWith("http")
        ? img
        : `${BASE_URL}/uploads/warranties/${img}`;
      return `
        <div style="border-radius: 6px; overflow: hidden; border: 1px solid #cbd5e1; background: #fff; aspect-ratio: 1/1;">
          <img
            src="${src}"
            loading="lazy"
            onclick="window.open('${src}', '_blank')"
            style="width: 100%; height: 100%; object-fit: cover; cursor: pointer; display: block;"
          />
        </div>
      `;
    })
    .join("");
}

function openImageLightbox(imageUrls) {
  const lightbox = document.getElementById("wr-lightbox");
  const mainImg = document.getElementById("wr-lightbox-main");
  const thumbsBox = document.getElementById("wr-lightbox-thumbs");
  if (!lightbox || !mainImg || !thumbsBox) return;

  const images = parseImageList(imageUrls);
  if (images.length === 0) return;

  const urls = images.map((img) =>
    img.startsWith("http") ? img : `${BASE_URL}/uploads/warranties/${img}`,
  );

  mainImg.src = urls[0];
  thumbsBox.innerHTML = urls
    .map(
      (url) => `
      <img src="${url}" onclick="document.getElementById('wr-lightbox-main').src='${url}'"
        style="width: 60px; height: 60px; object-fit: cover; border-radius: 6px; border: 2px solid #fff; cursor: pointer;" />
    `,
    )
    .join("");

  lightbox.style.display = "flex";
}

function initWarrantySocket() {
  if (typeof window.io === "undefined") return;

  // Lấy BASE_URL cho kết nối Socket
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
      filterWarranties(); // Render lại bảng để hiện thêm ảnh/cập nhật số lượng ảnh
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
}

function attachWarrantyEvents() {
  document.addEventListener("click", (e) => {
    if (e.target.closest("#btn-add-warranty")) {
      e.preventDefault();
      openWrModal(null);

      const headerCode = document.getElementById("wr-header-ticket-code");
      const hiddenCode = document.getElementById("wr-ticket-code-hidden");
      const qrContainer = document.getElementById("wr-qr-container");

      if (headerCode) headerCode.innerText = "";
      if (hiddenCode) hiddenCode.value = "";
      if (qrContainer) qrContainer.style.display = "none";
      renderWarrantyGallery([]);
    }

    if (e.target.closest("#wr-btn-x") || e.target.closest("#wr-btn-cancel")) {
      e.preventDefault();
      const modal = document.getElementById("wr-main-modal");
      const qrContainer = document.getElementById("wr-qr-container");
      if (modal) modal.style.setProperty("display", "none", "important");
      if (qrContainer) qrContainer.style.display = "none";
    }

    if (e.target.closest("#wr-btn-qr")) {
      e.preventDefault();
      const qrContainer = document.getElementById("wr-qr-container");
      if (qrContainer) {
        const isHidden =
          qrContainer.style.display === "none" ||
          qrContainer.style.display === "";
        qrContainer.style.display = isHidden ? "block" : "none";
      }
    }

    if (e.target.closest(".w-tab")) {
      const tab = e.target.closest(".w-tab");
      document
        .querySelectorAll(".w-tab")
        .forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      filterWarranties();
    }

    if (e.target.closest(".btn-view-warranty-images")) {
      const btn = e.target.closest(".btn-view-warranty-images");
      const w = allWarranties.find((x) => x.id == btn.dataset.id);
      if (w) openImageLightbox(w.image_urls);
    }

    if (e.target.id === "wr-lightbox-close" || e.target.id === "wr-lightbox") {
      const lightbox = document.getElementById("wr-lightbox");
      if (lightbox) lightbox.style.display = "none";
    }

    if (e.target.closest(".btn-edit-warranty")) {
      const btn = e.target.closest(".btn-edit-warranty");
      const id = btn.dataset.id;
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
