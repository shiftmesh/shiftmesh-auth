export function safeNextPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return "/";
  }

  const pathOnly = value.split("?")[0] ?? "";
  if (pathOnly === "/login" || pathOnly.startsWith("/login/")) {
    return "/";
  }

  return value;
}
