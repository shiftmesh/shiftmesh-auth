import { expect, test } from "@playwright/test";
import {
  E2E_EFFECTIVE,
  E2E_EMAIL,
  E2E_PASSWORD,
  E2E_PATIENT_NAME,
  E2E_REFERENCE,
  E2E_SOURCE,
  E2E_WORDING,
} from "./constants.cjs";
import { readLocalCaseState } from "./local-stack.cjs";

test("operational user saves and completes eligibility on a new fictional case", async ({ page }) => {
  const htmlProbe = await page.goto("/login");
  expect(htmlProbe?.ok()).toBeTruthy();
  const html = await page.content();
  expect(html.includes("supabase.co")).toBeFalsy();
  expect(html.includes("wwevkmvazkdhjzspfnrq")).toBeFalsy();

  await page.goto("/login?next=/vob");
  await page.getByLabel("Email").fill(E2E_EMAIL);
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/vob");

  const row = page.getByRole("row", { name: new RegExp(E2E_PATIENT_NAME) });
  await row.getByRole("button", { name: "Start Verification" }).click();
  await page.waitForURL(/\/vob\/VOB-\d+$/);
  const code = page.url().split("/").pop() ?? "";
  expect(code.startsWith("VOB-")).toBeTruthy();
  await expect(page.getByRole("heading", { level: 1, name: E2E_PATIENT_NAME })).toBeVisible();

  const eligibility = page.locator("section", {
    has: page.getByRole("heading", { name: "2. VOB eligibility" }),
  });
  await eligibility.getByLabel("Eligibility finding").selectOption("active");
  await eligibility.getByLabel("Verification source").fill(E2E_SOURCE);
  await eligibility.getByLabel("Effective date").fill(E2E_EFFECTIVE);
  await eligibility.getByLabel("Payer coverage wording").fill(E2E_WORDING);
  await eligibility.getByLabel("Reference number").fill(E2E_REFERENCE);
  await eligibility.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { name: "Eligibility draft saved" })).toBeVisible();

  await page.reload();
  await expect(eligibility.getByLabel("Verification source")).toHaveValue(E2E_SOURCE);
  await expect(eligibility.getByLabel("Effective date")).toHaveValue(E2E_EFFECTIVE);
  await expect(eligibility.getByLabel("Payer coverage wording")).toHaveValue(E2E_WORDING);
  await expect(eligibility.getByLabel("Reference number")).toHaveValue(E2E_REFERENCE);
  await expect(eligibility).toContainText("Needs Review");
  const insurance = page.locator("section", {
    has: page.getByRole("heading", { name: "1. Patient & Insurance" }),
  });
  await expect(
    insurance.locator("dt", { hasText: "Insurance eligibility" }).locator("xpath=following-sibling::dd"),
  ).toHaveText("Pending");

  await eligibility.getByRole("button", { name: "Complete eligibility" }).click();
  await expect(page.getByRole("heading", { name: "Eligibility checklist item complete" })).toBeVisible();
  await page.reload();
  await expect(eligibility).toContainText("Checklist: Complete");
  await expect(page.locator("header").getByText("In Progress", { exact: true })).toBeVisible();

  const stored = readLocalCaseState();
  expect(stored.code).toBe(code);
  expect(stored.queue).toBe("in_progress");
  expect(stored.eligibility).toBe("active");
  expect(stored.effective).toBe(E2E_EFFECTIVE);
  expect(stored.source).toBe(E2E_SOURCE);
  expect(stored.wording).toBe(E2E_WORDING);
  expect(stored.reference).toBe(E2E_REFERENCE);
  expect(stored.coverage).toBe("pending");
  expect(stored.cases).toBe("1");
  expect(stored.checklist).toBe("complete");
  expect(stored.drafts).toBe("1");
  expect(stored.completes).toBe("1");
  expect(Number(stored.audits)).toBeGreaterThanOrEqual(3);
});
