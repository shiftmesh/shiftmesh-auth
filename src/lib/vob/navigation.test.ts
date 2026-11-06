import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { staffActions } from "../../data/action-queue.ts";
import { dashboardActionQueue } from "../../data/dashboard.ts";
import { getReportsSnapshot } from "../../data/reports.ts";
import { PA_QUEUE_HREF } from "../prior-authorization/navigation.ts";
import { VOB_WORK_QUEUE_HREF, caseLinkLabel, vobDestination } from "./navigation.ts";

describe("vob destination", () => {
  it("opens a workspace only for a canonical VOB code", () => {
    assert.equal(vobDestination("VOB-1001"), "/vob/VOB-1001");
    assert.equal(vobDestination(null), VOB_WORK_QUEUE_HREF);
    assert.equal(vobDestination(undefined), VOB_WORK_QUEUE_HREF);
    assert.equal(vobDestination(""), VOB_WORK_QUEUE_HREF);
    assert.equal(vobDestination("SM-1001"), VOB_WORK_QUEUE_HREF);
    assert.equal(vobDestination("vob-1001"), VOB_WORK_QUEUE_HREF);
    assert.equal(caseLinkLabel(VOB_WORK_QUEUE_HREF, "Open Case"), "VOB queue");
    assert.equal(caseLinkLabel(PA_QUEUE_HREF, "Open Case"), "Prior authorization queue");
    assert.equal(caseLinkLabel("/prior-authorizations/PA-1002", "Open Case"), "Open Case");
  });
});

describe("fictional VOB navigation", () => {
  it("keeps Action Queue verification rows on the work queue", () => {
    const vobActions = staffActions.filter((action) => action.source === "VOB");
    assert.ok(vobActions.length > 0);
    for (const action of vobActions) {
      assert.equal(action.href, VOB_WORK_QUEUE_HREF);
      assert.match(action.patientId, /^SM-/);
      assert.equal(action.href.includes(action.patientId), false);
    }

    const authorizationActions = staffActions.filter(
      (action) => action.source === "Prior Authorization",
    );
    assert.ok(authorizationActions.length > 0);
    for (const action of authorizationActions) {
      assert.equal(action.href, PA_QUEUE_HREF);
      assert.equal(/\/PA-\d+/.test(action.href), false);
    }
  });

  it("keeps Reports attention links off patient-id VOB workspaces", () => {
    const attention = getReportsSnapshot("month").attention;
    const vobAttention = attention.filter((action) => action.source === "VOB");
    assert.ok(vobAttention.length > 0);
    for (const action of attention) {
      assert.equal(/^\/vob\/SM-/.test(action.href), false);
      assert.equal(/\/prior-authorizations\/PA-/.test(action.href), false);
      if (action.source === "VOB") {
        assert.equal(action.href, VOB_WORK_QUEUE_HREF);
      }
      if (action.source === "Prior Authorization") {
        assert.equal(action.href, PA_QUEUE_HREF);
      }
    }
    for (const risk of getReportsSnapshot("month").riskCases) {
      assert.equal(risk.href, PA_QUEUE_HREF);
    }
  });

  it("keeps the Command Center sample off patient-id VOB workspaces", () => {
    const maria = dashboardActionQueue.find((item) => item.id === "aq-maria-thompson");
    assert.ok(maria);
    assert.equal(maria.patientName, "Maria Thompson");
    assert.equal(maria.patientId, "SM-1001");
    assert.equal(maria.actionHref, VOB_WORK_QUEUE_HREF);
    for (const item of dashboardActionQueue) {
      assert.equal(/^\/vob\/SM-/.test(item.actionHref ?? ""), false);
      assert.equal(/\/prior-authorizations\/PA-/.test(item.actionHref ?? ""), false);
    }
    const authorizationSamples = dashboardActionQueue.filter((item) => item.id !== maria.id);
    assert.ok(authorizationSamples.length > 0);
    for (const item of authorizationSamples) {
      assert.equal(item.actionHref, PA_QUEUE_HREF);
    }
  });
});
