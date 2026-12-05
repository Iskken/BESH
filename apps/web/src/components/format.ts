import { format, formatTotal, type Money, type Total } from "@lurk/shared";

export { format, formatTotal };

const dt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" });
const d = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Europe/Budapest" });

/** "5 Dec, 09:12" (Budapest time). */
export function observed(iso: string): string {
  return dt.format(new Date(iso));
}
export function day(iso: string): string {
  return d.format(new Date(iso));
}

export function money(m: Money | null | undefined): string {
  return format(m ?? null);
}

export function total(t: Total | null | undefined): string {
  return t ? formatTotal(t) : "unknown";
}

export const REC_LABEL: Record<string, string> = {
  buy: "Consider now",
  substitute: "Substitute",
  wait: "Wait",
  consolidate: "Consolidate",
  skip: "Skip",
  clarify: "Needs your answer",
};

export const STATE_LABEL: Record<string, string> = {
  active: "Active",
  needs_input: "Needs input",
  paused: "Paused",
  done: "Closed",
};

export function tagLabel(tag: string): string {
  const [k, v] = tag.split(":");
  return v ? `${k}: ${v.replace(/_/g, " ")}` : tag.replace(/_/g, " ");
}
