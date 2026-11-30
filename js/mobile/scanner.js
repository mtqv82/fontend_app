let html5QrcodeScanner = null;

export function startScanner(onSuccessCallback) {
  document.getElementById("scanner-container").style.display = "flex";

  if (!html5QrcodeScanner) {
    html5QrcodeScanner = new Html5QrcodeScanner(
      "reader",
      {
        fps: 10,
        qrbox: { width: 250, height: 150 },
      },
      false,
    );
  }

  html5QrcodeScanner.render(
    (text) => {
      onSuccessCallback(text);
    },
    () => {
      // Đang lướt tìm mã thì không làm gì cả
    },
  );
}

export function stopScanner() {
  if (html5QrcodeScanner) html5QrcodeScanner.clear();
  document.getElementById("scanner-container").style.display = "none";
}
