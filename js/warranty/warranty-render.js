import { BASE_URL } from "./../api/config.js";
import { parseImageList } from "./warranty-core.js";

export function renderWarrantyGallery(imageUrls) {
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

export function openImageLightbox(imageUrls) {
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
