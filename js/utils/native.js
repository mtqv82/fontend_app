// Việc cần tới máy tính. Bản app mới: window.qv (preload.js). Bản app cũ (còn quyền Node): window.require.
export async function copyNative(text) {
  if (window.qv) return window.qv.copy(text);
  window.require("electron").clipboard.writeText(text);
}
export async function openPathNative(dir) {
  if (window.qv) return window.qv.openPath(dir);
  return window.require("electron").shell.openPath(dir);
}
export function openUrlNative(url) {
  if (window.qv) return void window.qv.openExternal(url);
  if (window.require) return void window.require("electron").shell.openExternal(url);
  window.open(url, "_blank", "noopener");
}
