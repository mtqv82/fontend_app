// warranty-events.js (File chính)
import { BASE_URL } from "./../api/config.js";
import {
  fetchWarranties,
  createWarranty,
  updateWarrantyStatus,
} from "./api.js";
import { renderWarranties } from "./warranty-ui.js";
import { openWrModal, showCustomerSuggest } from "./warranty-modal.js";

import {
  allWarranties,
  setWarranties,
  parseImageList,
} from "./warranty-core.js";
import { renderWarrantyGallery, openImageLightbox } from "./warranty-render.js";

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
    const data = await fetchWarranties();
    setWarranties(data);
  } catch (e) {
    setWarranties([]);
  } finally {
    filterWarranties();
  }
}

function filterWarranties() {
  // ... Bê nguyên ruột hàm filterWarranties cũ sang đây
}

function initWarrantySocket() {
  if (typeof window.io === "undefined") return;

  const socket = window.io(BASE_URL);

  // 1. Nhận Ảnh Mới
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

  // 2. Nhận Thông tin cập nhật (như bác vừa làm)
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
        document.getElementById("wr-cus-name").value =
          updatedTicket.customer_name || "";
        document.getElementById("wr-cus-phone").value =
          updatedTicket.customer_phone || "";
        document.getElementById("wr-status").value =
          updatedTicket.status || "receiving";
      }
    } else {
      allWarranties.unshift(updatedTicket);
      filterWarranties();
    }
  });
}

function attachWarrantyEvents() {
  // ... Bê TOÀN BỘ ruột hàm attachWarrantyEvents cũ (đoạn addEventListener) vào đây
}
