/** Tiny structured logger. Never log raw user comments by default (architecture §7.1). */
export function logEvent(event: string, data: Record<string, unknown> = {}): void {
  if (process.env.LURK_QUIET) return;
  console.log(`[lurk] ${event} ${JSON.stringify(data)}`);
}
