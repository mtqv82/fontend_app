import { allWarranties, parseImageList } from "./warranty-core.js";
import { renderWarrantyGallery } from "./warranty-render.js";
import { getSocket } from "../api/socket.js";

export function initWarrantySocket(_baseUrl, onFilter) {
  getSocket()
    .then((socket) => attachWarrantyHandlers(socket, onFilter))
    .catch(() => {});
}

function attachWarrantyHandlers(socket, onFilter) {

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
      onFilter();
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
      onFilter();

      const currentTicketCode = document.getElementById(
        "wr-ticket-code-hidden",
      )?.value;
      if (currentTicketCode === updatedTicket.ticket_code) {
        const nameEl = document.getElementById("wr-cus-name");
        const phoneEl = document.getElementById("wr-cus-phone");
        const statusEl = document.getElementById("wr-status");

        if (nameEl) nameEl.value = updatedTicket.customer_name || "";
        if (phoneEl) phoneEl.value = updatedTicket.customer_phone || "";
        if (statusEl) statusEl.value = updatedTicket.status || "Mới tiếp nhận";
      }
    } else {
      allWarranties.unshift(updatedTicket);
      onFilter();
    }
  });
}
