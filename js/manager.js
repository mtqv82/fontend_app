import { fetchServerInfo } from "./api.js";

export async function updateServerHeaderInfo() {
  const statusEl = document.getElementById("srv-status");
  const ipEl = document.getElementById("srv-ip");
  const devicesEl = document.getElementById("srv-devices");
  const ramEl = document.getElementById("srv-ram");
  const diskEl = document.getElementById("srv-disk");

  if (!statusEl) return;

  const info = await fetchServerInfo();

  if (!info) {
    statusEl.className = "srv-pill offline";
    statusEl.innerHTML = `<span class="srv-dot"></span><span>Server Offline</span>`;
    ipEl?.classList.add("srv-hidden");
    devicesEl?.classList.add("srv-hidden");
    ramEl?.classList.add("srv-hidden");
    diskEl?.classList.add("srv-hidden");
    return;
  }

  statusEl.className = "srv-pill online";
  statusEl.innerHTML = `<span class="srv-dot"></span><span>Server Online</span>`;

  if (ipEl) {
    ipEl.textContent = `${info.lan_ip}:${info.port}`;
    ipEl.classList.remove("srv-hidden");
  }

  if (devicesEl) {
    document.getElementById("srv-devices-text").textContent =
      `${info.connected_devices} thiết bị`;
    devicesEl.classList.remove("srv-hidden");
  }

  if (ramEl && info.memory) {
    document.getElementById("srv-ram-text").textContent =
      `RAM: ${info.memory.used_gb}/${info.memory.total_gb} GB (${info.memory.used_percent}%)`;
    ramEl.classList.toggle("warn", info.memory.used_percent >= 85);
    ramEl.classList.remove("srv-hidden");
  }

  if (diskEl && info.disk) {
    document.getElementById("srv-disk-text").textContent =
      `Ổ ${info.disk.drive}: Trống ${info.disk.free_gb}/${info.disk.total_gb} GB`;
    diskEl.classList.toggle("warn", info.disk.free_gb < 10);
    diskEl.classList.remove("srv-hidden");
  }
}
