export function crmFieldValue(value: unknown, placeholder?: string): string {
  const text = String(value ?? "").trim();
  const normalized = text.toLowerCase();
  return normalized === "add details" || normalized === placeholder?.toLowerCase() ? "" : text;
}
