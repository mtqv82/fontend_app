let selectedFiles = [];

export function getSelectedFiles() {
  return selectedFiles;
}

export function clearSelectedFiles() {
  selectedFiles = [];
  renderPreviews();
}

export function handleFileInput(event) {
  const files = Array.from(event.target.files);
  if (files.length > 0) {
    selectedFiles = selectedFiles.concat(files);
    renderPreviews();
  }
  event.target.value = ""; // Reset input
}

export function removeImage(index) {
  selectedFiles.splice(index, 1);
  renderPreviews();
}

function renderPreviews() {
  const previewGrid = document.getElementById("preview-grid");
  document.getElementById("img-count").innerText = selectedFiles.length;

  previewGrid.innerHTML = "";
  previewGrid.style.display = selectedFiles.length > 0 ? "flex" : "none";

  selectedFiles.forEach((file, index) => {
    const url = URL.createObjectURL(file);
    previewGrid.innerHTML += `
      <div class="img-preview-item">
        <img src="${url}">
        <!-- Gọi hàm removeImage toàn cục từ window -->
        <button type="button" class="btn-remove-img" onclick="window.removeImage(${index})">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>`;
  });
}
