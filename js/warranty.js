import { BASE_URL } from "./api/config.js";
import { fetchWarranties } from "./api.js";
import { renderWarranties } from "./warranty/warranty-ui.js";
import { allWarranties, setWarranties, isOpen, isOverdue } from "./warranty/warranty-core.js";
import { initWarrantySocket } from "./warranty/warranty-socket.js";
import { initWarrantyEvents } from "./warranty/warranty-events.js";

let isWarrantyEventsAttached = false;

export function initWarrantyPage() {
  loadWarranties();
  if (!isWarrantyEventsAttached) {
    initWarrantyEvents({ onFilter: filterWarranties, onReload: loadWarranties });
    initWarrantySocket(BASE_URL, filterWarranties);
    isWarrantyEventsAttached = true;
  }
}

async function loadWarranties() {
  try {
    setWarranties(await fetchWarranties());
  } catch (e) {
    setWarranties([]);
  } finally {
    filterWarranties();
  }
}

const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/g, "d");

function matchTab(w, tab) {
  if (tab === "all") return true;
  if (tab === "open") return isOpen(w);
  if (tab === "overdue") return isOverdue(w);
  return w.status === tab;
}

function renderCounts() {
  const list = allWarranties;
  const count = (tab) => list.filter((w) => matchTab(w, tab)).length;
  document.querySelectorAll(".wv-tabs [data-count]").forEach((el) => {
    el.textContent = count(el.dataset.count);
  });
  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  set("wv-stat-open", count("open"));
  set("wv-stat-overdue", count("overdue"));
  set("wv-stat-ready", count("Đã xong"));
  set("wv-stat-done", count("Đã trả khách"));
  const now = new Date();
  const doneMonth = list.filter((w) => {
    if (w.status !== "Đã trả khách" || !w.return_date) return false;
    const d = new Date(w.return_date);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;
  set("wv-stat-done-month", `tháng này: ${doneMonth}`);
}

function filterWarranties() {
  const txt = norm(document.getElementById("warranty-search")?.value.trim());
  const tab = document.querySelector(".wv-tabs .w-tab.active")?.dataset.status || "all";

  const filtered = allWarranties.filter((w) => {
    if (!matchTab(w, tab)) return false;
    if (!txt) return true;
    return [w.ticket_code, w.customer_name, w.customer_phone, w.product_name, w.serial_number, w.issue_description, w.note]
      .some((v) => norm(v).includes(txt));
  });

  // Quá hẹn lên đầu, rồi phiếu mới nhận
  filtered.sort((a, b) => (isOverdue(b) ? 1 : 0) - (isOverdue(a) ? 1 : 0));
  renderCounts();
  renderWarranties(filtered);
}
