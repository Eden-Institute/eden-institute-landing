/**
 * A random v4 UUID that also works in older browsers.
 *
 * crypto.randomUUID() only exists from Safari 15.4, Chrome 92 and Firefox 95. On
 * 2027-01-01 a mother on Safari 15.1 could not get the free week: the sign-up form
 * called it before sending anything, so every try ended in an error and nothing
 * reached the server. Use newId() in browser code, never crypto.randomUUID().
 */
export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
