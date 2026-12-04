import { parseImageList, imageSrc } from "./warranty-core.js";
import { escapeHtml } from "../utils/utils.js";

let galleryUrls = [];

export function renderWarrantyGallery(imageUrls) {
  const gallery = document.getElementById("wr-image-gallery");
  if (!gallery) return;

  galleryUrls = parseImageList(imageUrls).map(imageSrc);

  if (galleryUrls.length === 0) {
    gallery.innerHTML = `
      <div class="wv-gempty"><i class="fa-regular fa-images"></i>
        Chưa có ảnh.<br />Bấm "Chụp bằng ĐT" để chụp ảnh tình trạng máy.
      </div>`;
    return;
  }

  gallery.innerHTML = galleryUrls
    .map((src, i) => `<div class="wv-gimg" data-gidx="${i}"><img src="${escapeHtml(src)}" loading="lazy" /></div>`)
    .join("");
}

/** Bấm ảnh trong modal -> mở lightbox tại ảnh đó */
export function openGalleryImage(idx) {
  if (galleryUrls.length) openImageLightbox(galleryUrls, Number(idx) || 0);
}

export function openImageLightbox(imageUrls, start = 0) {
  const lightbox = document.getElementById("wr-lightbox");
  const mainImg = document.getElementById("wr-lightbox-main");
  const thumbsBox = document.getElementById("wr-lightbox-thumbs");
  if (!lightbox || !mainImg || !thumbsBox) return;

  const urls = parseImageList(imageUrls).map(imageSrc);
  if (urls.length === 0) return;

  const show = (i) => {
    mainImg.src = urls[i];
    thumbsBox.querySelectorAll("img").forEach((t, k) => t.classList.toggle("on", k === i));
  };
  thumbsBox.innerHTML = urls.length > 1 ? urls.map((u) => `<img src="${escapeHtml(u)}" />`).join("") : "";
  thumbsBox.querySelectorAll("img").forEach((t, k) => (t.onclick = () => show(k)));
  show(Math.min(start, urls.length - 1));
  lightbox.style.display = "flex";
}
