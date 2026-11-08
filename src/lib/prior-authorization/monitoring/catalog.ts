/** Fictional monitoring windows. They do not create an authorization period. */

export const AUTHORIZATION_MONITOR_ADAPTER_ID = "simulated-authorization-monitor";

export type AuthorizationMonitorRule = {
  id: string;
  version: string;
  serviceName: string;
  expirationWarningDays: number;
  remainingUnitWarning: number;
  evidenceReference: string;
};

export const AUTHORIZATION_MONITOR_RULES: readonly AuthorizationMonitorRule[] = [
  {
    id: "FM-MM-2026",
    version: "2026.1",
    serviceName: "Medication management",
    expirationWarningDays: 30,
    remainingUnitWarning: 2,
    evidenceReference: "FM-EV-MM-2026",
  },
  {
    id: "FM-PSY-2026",
    version: "2026.1",
    serviceName: "Psychological testing",
    expirationWarningDays: 21,
    remainingUnitWarning: 1,
    evidenceReference: "FM-EV-PSY-2026",
  },
  {
    id: "FM-TMS-2026",
    version: "2026.1",
    serviceName: "TMS",
    expirationWarningDays: 14,
    remainingUnitWarning: 2,
    evidenceReference: "FM-EV-TMS-2026",
  },
  {
    id: "FM-SPRAVATO-2026",
    version: "2026.1",
    serviceName: "Spravato",
    expirationWarningDays: 14,
    remainingUnitWarning: 1,
    evidenceReference: "FM-EV-SPRAVATO-2026",
  },
  {
    id: "FM-THERAPY-2026",
    version: "2026.1",
    serviceName: "Psychotherapy",
    expirationWarningDays: 30,
    remainingUnitWarning: 2,
    evidenceReference: "FM-EV-THERAPY-2026",
  },
];
