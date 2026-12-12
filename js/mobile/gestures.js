// Vuốt từ đầu danh sách kéo xuống để tải lại (giống app điện thoại).
const THRESHOLD = 70;

/** onRefresh: hàm tải lại của tab đang mở (trả Promise hoặc không) */
export function initPullToRefresh(onRefresh) {
  const view = document.getElementById("view-list");
  const box = document.getElementById("ptr");
  const icon = box.querySelector("i");
  let y0 = null;
  let dist = 0;
  let busy = false;

  const set = (d, spin = false) => {
    box.style.transform = `translateY(${Math.max(0, d) - 54}px)`;
    box.style.opacity = String(Math.min(1, d / THRESHOLD));
    box.classList.toggle("ready", d >= THRESHOLD);
    icon.className = spin ? "fa-solid fa-rotate-right fa-spin" : "fa-solid fa-arrow-down";
    icon.style.transform = spin ? "" : `rotate(${Math.min(180, (d / THRESHOLD) * 180)}deg)`;
  };

  view.addEventListener("touchstart", (e) => {
    const open = !document.getElementById("viewer").hidden || !document.getElementById("sheet").hidden;
    y0 = !busy && !open && window.scrollY <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
    dist = 0;
  }, { passive: true });

  view.addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    const dy = e.touches[0].clientY - y0;
    if (dy <= 0 || window.scrollY > 0) {
      if (dist) set(0);
      dist = 0;
      return;
    }
    dist = Math.min(110, dy * 0.5); // kéo có lực cản
    box.style.transition = "none";
    set(dist);
  }, { passive: true });

  view.addEventListener("touchend", async () => {
    if (y0 === null) return;
    y0 = null;
    box.style.transition = "";
    if (dist >= THRESHOLD) {
      busy = true;
      set(THRESHOLD, true);
      try {
        await onRefresh();
      } catch {}
      await new Promise((r) => setTimeout(r, 450));
      busy = false;
    }
    dist = 0;
    set(0);
  });
}
