/** idempotencyKey = sha256(canonicalUrl + comment + minute bucket) (architecture §9). */
export async function idempotencyKey(canonicalUrl: string, comment: string, now: number = Date.now()): Promise<string> {
  const bucket = Math.floor(now / 60_000);
  const bytes = new TextEncoder().encode(`${canonicalUrl}\n${comment}\n${bucket}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
