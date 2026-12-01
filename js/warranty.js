import { BASE_URL } from "./api/config.js";
import {
  fetchWarranties,
  createWarranty,
  updateWarrantyStatus,
} from "./api.js";
import { renderWarranties } from "./../js/warranty/warranty-ui.js";
import {
  allWarranties,
  setWarranties,
} from "./../js/warranty/warranty-core.js";
import { initWarrantySocket } from "./../js/warranty/warranty-socket.js";
import { initWarrantyEvents } from "./../js/warranty/warranty-events.js";

let isWarrantyEventsAttached = false;

export function initWarrantyPage() {
  loadWarranties();
  if (!isWarrantyEventsAttached) {
    initWarrantyEvents({
      onFilter: filterWarranties,
      onReload: loadWarranties,
      createWarranty,
      updateWarrantyStatus,
    });
    initWarrantySocket(BASE_URL, filterWarranties);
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

  const filtered = allWarranties.filter((w) => {
    const matchStatus = tab === "all" || w.status === tab;
    const matchText =
      (w.customer_name || "").toLowerCase().includes(txt) ||
      (w.customer_phone || "").includes(txt) ||
      (w.product_name || "").toLowerCase().includes(txt) ||
      (w.serial_number || "").toLowerCase().includes(txt) ||
      (w.ticket_code || "").toLowerCase().includes(txt);
    return matchStatus && matchText;
  });

  renderWarranties(filtered);
}
