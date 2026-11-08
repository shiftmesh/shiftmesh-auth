import type { AuthorizationMonitor } from "@/lib/prior-authorization/monitoring/monitor";

const PACKET_NOTICE =
  "Packet readiness is not payer approval, treatment authorization, or billing authorization.";

export type AuthorizationUse = {
  packetLabel: string;
  authorizationLabel: string;
  notice: string;
};

export function describeAuthorizationUse(
  monitor: AuthorizationMonitor,
  packetDisposition: string,
): AuthorizationUse {
  return {
    packetLabel: packetLabel(packetDisposition),
    authorizationLabel: authorizationLabel(monitor.status),
    notice: noticeFor(monitor),
  };
}

function packetLabel(disposition: string) {
  switch (disposition) {
    case "submission_ready":
      return "Packet draft complete";
    case "not_required":
      return "Packet not required";
    case "blocked":
      return "Packet draft blocked";
    default:
      return "Packet draft unavailable";
  }
}

function authorizationLabel(status: AuthorizationMonitor["status"]) {
  switch (status) {
    case "approved":
      return "Current approval";
    case "denied":
      return "Denied";
    case "pending":
      return "Pending";
    case "expired":
    case "exhausted":
      return "Not currently usable";
    case "unknown":
      return "Unknown";
  }
}

function noticeFor(monitor: AuthorizationMonitor) {
  if (monitor.status === "expired") {
    return `The recorded authorization is not currently usable. The stored expiration date has passed. ${PACKET_NOTICE}`;
  }
  if (monitor.status === "exhausted") {
    return `The recorded authorization is not currently usable. The stored approved units have been used. ${PACKET_NOTICE}`;
  }
  if (monitor.status === "unknown") {
    return `Authorization status is unknown. Missing, conflicting, or unreliable facts are not an approval. ${PACKET_NOTICE}`;
  }
  if (monitor.status === "denied") {
    return `The stored decision is denied. ${PACKET_NOTICE}`;
  }
  if (monitor.status === "pending") {
    return `No payer decision is recorded. Pending is not an approval. ${PACKET_NOTICE}`;
  }
  return `The stored approval has not expired and remaining units are available. ${PACKET_NOTICE}`;
}
