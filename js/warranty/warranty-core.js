export let allWarranties = [];

export function setWarranties(data) {
  allWarranties = data || [];
}

export function parseImageList(imageUrls) {
  if (!imageUrls) return [];
  if (Array.isArray(imageUrls)) return imageUrls;
  try {
    const parsed = JSON.parse(imageUrls);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}
