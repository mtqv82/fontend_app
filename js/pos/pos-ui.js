// Chuyển tab: Bán hàng / Hóa đơn / Công nợ
export function initPosTabs() {
  const tabs = document.querySelectorAll(".qv-pos .qp-tab");
  const show = (tab) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.classList.toggle("active", on);
      document.getElementById(t.dataset.target)?.classList.toggle("active-view", on);
    });
    window.dispatchEvent(new CustomEvent("posTabShown", { detail: tab.dataset.target }));
  };
  tabs.forEach((t) => t.addEventListener("click", () => show(t)));
  fitHeight();
}

// Vùng POS cao vừa khít cửa sổ (đầu trang cao thấp khác nhau tùy máy)
function fitHeight() {
  const root = document.querySelector(".qv-pos");
  if (!root) return;
  const apply = () => {
    if (!root.offsetParent) return;
    const top = root.getBoundingClientRect().top + (root.closest(".content-wrapper")?.scrollTop || 0);
    root.style.setProperty("--qp-h", Math.max(window.innerHeight - top - 22, 520) + "px");
  };
  window.addEventListener("resize", apply);
  new MutationObserver(apply).observe(root.closest(".page-section") || root, { attributes: true, attributeFilter: ["class", "style"] });
  apply();
}

/** Mở 1 tab theo id view (vd từ nút "Xem công nợ") */
export function showPosTab(viewId) {
  document.querySelector(`.qv-pos .qp-tab[data-target="${viewId}"]`)?.click();
}
