import { fetchServerInfo } from "./api.js";

// Thanh trên cùng: trạng thái máy chủ (online, IP, số máy, RAM, ổ đĩa có thanh đo) + đồng hồ.
const DAYS = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
const p2 = (n) => String(n).padStart(2, "0");
let clockStarted = false;
function startClock() {
  if (clockStarted) return;
  clockStarted = true;
  const tick = () => {
    const d = new Date();
    const t = document.getElementById("hd-time");
    const dt = document.getElementById("hd-date");
    if (t) t.textContent = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
    if (dt) dt.textContent = `${DAYS[d.getDay()]}, ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
  };
  tick();
  setInterval(tick, 10000);
}

/** Thanh đo: % -> bề rộng + màu (xanh / vàng / đỏ) */
function meter(pill, bar, pct, warnAt, badAt) {
  pct = Math.max(0, Math.min(100, Number(pct) || 0));
  if (bar) bar.style.width = `${pct}%`;
  pill.classList.toggle("warn", pct >= warnAt && pct < badAt);
  pill.classList.toggle("bad", pct >= badAt);
}

export async function updateServerHeaderInfo() {
  startClock();
  const statusEl = document.getElementById("srv-status");
  const ipEl = document.getElementById("srv-ip");
  const devicesEl = document.getElementById("srv-devices");
  const ramEl = document.getElementById("srv-ram");
  const diskEl = document.getElementById("srv-disk");

  if (!statusEl) return;

  const info = await fetchServerInfo();

  if (!info) {
    statusEl.className = "srv-pill offline";
    statusEl.innerHTML = `<span class="srv-dot"></span><span>Mất kết nối máy chủ</span>`;
    ipEl?.classList.add("srv-hidden");
    devicesEl?.classList.add("srv-hidden");
    ramEl?.classList.add("srv-hidden");
    diskEl?.classList.add("srv-hidden");
    return;
  }

  statusEl.className = "srv-pill online";
  statusEl.innerHTML = `<span class="srv-dot"></span><span>Máy chủ online</span>`;

  if (ipEl) {
    ipEl.textContent = `${info.lan_ip}:${info.port}`;
    ipEl.classList.remove("srv-hidden");
  }

  if (devicesEl) {
    document.getElementById("srv-devices-text").textContent = `${info.connected_devices} máy đang mở`;
    devicesEl.classList.remove("srv-hidden");
  }

  if (ramEl && info.memory) {
    document.getElementById("srv-ram-text").textContent = `RAM ${info.memory.used_gb}/${info.memory.total_gb} GB`;
    ramEl.title = `RAM máy chủ đang dùng ${info.memory.used_percent}%`;
    meter(ramEl, document.getElementById("srv-ram-bar"), info.memory.used_percent, 75, 90);
    ramEl.classList.remove("srv-hidden");
  }

  if (diskEl && info.disk) {
    const total = Number(info.disk.total_gb) || 0;
    const free = Number(info.disk.free_gb) || 0;
    const used = total ? ((total - free) / total) * 100 : 0;
    document.getElementById("srv-disk-text").textContent = `Ổ ${info.disk.drive}: trống ${info.disk.free_gb} GB`;
    diskEl.title = `Ổ ${info.disk.drive}: trống ${free}/${total} GB`;
    // Đỏ khi còn dưới 10 GB (sao lưu có thể lỗi), vàng khi đã dùng trên 85%
    meter(diskEl, document.getElementById("srv-disk-bar"), used, 85, free < 10 ? 0 : 101);
    diskEl.classList.remove("srv-hidden");
  }
}
