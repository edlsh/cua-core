import type { Expectation } from "./schema.ts";

export type VerifyStatus = "satisfied" | "unsatisfied" | "unknown";

const CHECKED_FIELDS = ["value", "enabled", "selected"] as const;

export function wantsElement(item: Expectation): boolean {
  return item.role !== undefined || item.label !== undefined || CHECKED_FIELDS.some(field => item[field] !== undefined);
}

/** Names the target and fields only: expected and actual values can be private, so they stay out of logs. */
export function describeExpectation(item: Expectation): string {
  return [
    item.window_exists !== undefined ? `window_exists=${item.window_exists}` : "",
    item.role ?? "",
    item.label !== undefined ? JSON.stringify(item.label) : "",
    ...CHECKED_FIELDS.filter(field => item[field] !== undefined),
  ].filter(Boolean).join(" ");
}

/** Checks one element expectation against a full get_window_state read. A partial read never proves absence. */
export function checkElement(item: Expectation, state: Record<string, any>): VerifyStatus {
  // The driver lists display-only rows, such as static text, apart from the actionable elements.
  const rows: any[] = [...(state.elements ?? []), ...(state.observations ?? [])];
  const label = item.label?.toLowerCase();
  const matches = rows.filter(row =>
    (item.role === undefined || row.role === item.role)
    && (label === undefined || String(row.label ?? "").toLowerCase().includes(label)));
  let unknown = state.truncated === true || state.elements_complete === false;
  for (const row of matches) {
    const secure = row.is_password === true || row.role === "AXSecureTextField";
    const fields = CHECKED_FIELDS.filter(field => item[field] !== undefined).map((field): VerifyStatus => {
      if (row[field] === undefined || row[field] === null || (field === "value" && secure)) return "unknown";
      return String(row[field]) === String(item[field]) ? "satisfied" : "unsatisfied";
    });
    if (fields.every(status => status === "satisfied")) return "satisfied";
    if (!fields.includes("unsatisfied")) unknown = true;
  }
  return unknown ? "unknown" : "unsatisfied";
}
