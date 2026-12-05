// Quét mã vạch / QR.
// - Trình duyệt cho mở camera trực tiếp (HTTPS / localhost): quét liên tục trong khung camera.
// - Mở qua http://IP-máy-tính (WiFi nội bộ): trình duyệt chặn camera trực tiếp -> mở máy ảnh chụp 1 tấm rồi đọc mã từ ảnh.
// Thư viện html5-qrcode chỉ tải khi quét lần đầu.
import { shrinkImage } from "./images.js";

const LIB_URL = "./vendor/html5-qrcode.min.js";
const OPTS = { verbose: false, experimentalFeatures: { useBarCodeDetectorIfSupported: true } };
let libPromise = null;
let live = null; // Html5Qrcode đang quét
let onResult = null;
let onError = null;
let onBusy = null;

function loadLib() {
  if (window.Html5Qrcode) return Promise.resolve();
  if (!libPromise) {
    libPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = LIB_URL;
      s.onload = () => resolve();
      s.onerror = () => {
        libPromise = null;
        s.remove();
        reject(new Error("Không tải được bộ quét mã"));
      };
      document.head.appendChild(s);
    });
  }
  return libPromise;
}

export const canLiveScan = () => !!(window.isSecureContext && navigator.mediaDevices?.getUserMedia);

/** Đọc mã từ 1 ảnh chụp */
async function decodePhoto(file) {
  await loadLib();
  const reader = new window.Html5Qrcode("reader-file", OPTS);
  const tryDecode = async (f) => (await reader.scanFileV2(f, false)).decodedText;
  try {
    // Ảnh nhỏ đọc nhanh hơn; không ra thì thử lại ảnh gốc (mã vạch nhỏ cần đủ điểm ảnh)
    const small = await shrinkImage(file, 1600, 0.92);
    try {
      return await tryDecode(small);
    } catch (e) {
      if (small === file) throw e;
      return await tryDecode(file);
    }
  } finally {
    try {
      reader.clear();
    } catch {}
  }
}

/**
 * Bắt đầu quét. GỌI TRỰC TIẾP trong sự kiện bấm (trình duyệt chỉ cho mở máy ảnh khi người dùng vừa bấm).
 * @param {(text: string) => void} resultCb
 * @param {(msg: string) => void} errorCb
 * @param {(msg: string) => void} busyCb  báo "đang đọc mã…"
 */
export function startScan(resultCb, errorCb, busyCb) {
  onResult = resultCb;
  onError = errorCb;
  onBusy = busyCb;
  if (canLiveScan()) return openLive();
  loadLib().catch(() => {}); // tải sẵn trong lúc chụp
  document.getElementById("scan-photo").click();
}

async function openLive() {
  const box = document.getElementById("scanner");
  const msg = document.getElementById("scan-msg");
  box.hidden = false;
  box.classList.remove("err");
  msg.textContent = "";
  try {
    await loadLib();
    live = new window.Html5Qrcode("reader", OPTS);
    await live.start(
      { facingMode: "environment" },
      {
        fps: 12,
        qrbox: (vw, vh) => ({ width: Math.floor(Math.min(vw * 0.86, 340)), height: Math.floor(Math.min(vh * 0.5, 170)) }),
      },
      (text) => {
        closeLive();
        done(text);
      },
      () => {},
    );
  } catch (e) {
    box.classList.add("err");
    msg.innerHTML = '<i class="fa-solid fa-video-slash"></i>Không mở được camera để quét trực tiếp.<br />Bấm nút bên dưới để chụp ảnh mã.';
  }
}

export async function closeLive() {
  document.getElementById("scanner").hidden = true;
  const s = live;
  live = null;
  if (!s) return;
  try {
    if (s.isScanning) await s.stop();
    s.clear();
  } catch {}
}

function done(text) {
  navigator.vibrate?.(60);
  onResult?.(String(text).trim());
}

async function handlePhoto(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  await closeLive();
  onBusy?.("Đang đọc mã…");
  try {
    done(await decodePhoto(file));
  } catch (err) {
    onError?.(
      /tải được/.test(err?.message || "")
        ? err.message
        : "Không đọc được mã. Chụp gần hơn, đủ sáng, mã nằm ngang và rõ nét.",
    );
  }
}

export function initScanner() {
  document.getElementById("scan-photo").addEventListener("change", handlePhoto);
  document.getElementById("scan-photo-live").addEventListener("change", handlePhoto);
  document.getElementById("btn-scan-close").addEventListener("click", closeLive);
}
