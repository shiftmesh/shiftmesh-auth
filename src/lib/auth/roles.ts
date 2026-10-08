export const APP_ROLES = [
  "administrator",
  "manager",
  "vob_pa_specialist",
  "scheduler",
] as const;

export type AppRole = (typeof APP_ROLES)[number];

export function isAppRole(value: string): value is AppRole {
  return APP_ROLES.some((role) => role === value);
}

export function roleLabel(role: AppRole) {
  switch (role) {
    case "administrator":
      return "Administrator";
    case "manager":
      return "Manager";
    case "vob_pa_specialist":
      return "VOB/PA Specialist";
    case "scheduler":
      return "Scheduler";
  }
}
