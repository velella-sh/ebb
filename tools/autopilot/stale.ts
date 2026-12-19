import { protectedItem } from "./label.ts";
export const waiting = "waiting-on-author";
export const warning = "<!-- ebb-autopilot:waiting -->";
export const day = 86400000;
export function stale(
  labels: string[],
  openMilestone: boolean,
  updated: number,
  warned: number | undefined,
  now: number,
) {
  if (!labels.includes(waiting) || protectedItem(labels) || openMilestone) return;
  if (warned !== undefined && warned >= updated) return now - warned >= 7 * day ? "close" : undefined;
  return now - updated >= 30 * day ? "warn" : undefined;
}
