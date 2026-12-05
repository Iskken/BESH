/** Static brand artwork shared by the extension's two editors. */
export const LOGO = '<svg width="28" height="28" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="18" fill="#7850e8"/><path d="M23 17v22a8 8 0 0 0 8 8h12" fill="none" stroke="white" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="43" cy="22" r="5" fill="white"/></svg>';
export const HEART = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg>';
export function heartIcon() {
  const span = document.createElement("span");
  span.style.display = "inline-flex";
  span.innerHTML = HEART;
  return span;
}
