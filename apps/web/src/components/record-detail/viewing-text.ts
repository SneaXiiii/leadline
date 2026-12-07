/** "Sara is viewing", "Sara and Ali are viewing", "Sara, Ali and Hina are viewing". */
export function viewingText(names: readonly string[]): string {
  if (names.length === 0) return "";
  const list =
    names.length === 1
      ? (names[0] ?? "")
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
  return `${list} ${names.length === 1 ? "is" : "are"} viewing`;
}
