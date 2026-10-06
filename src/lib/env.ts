/**
 * Typed public env for the prototype.
 * Do not add secret keys here. Server-only secrets belong in a later auth/data layer.
 */
export function getPublicEnv() {
  return {
    appName: process.env.NEXT_PUBLIC_APP_NAME ?? "ShiftMesh Auth",
  };
}
