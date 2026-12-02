export function isUsableClasscardStaffId(value: unknown): boolean {
  const id = String(value ?? "").trim();
  return Boolean(id) && !/^legacy-/i.test(id);
}
