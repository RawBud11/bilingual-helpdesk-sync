// Category and priority rules: helpdesk category when valid, keyword safety
// net otherwise, and priority floors nobody can go below.
import { expect, test } from "vitest";
import { categoryFromHelpdesk, classify, priorityFromHelpdesk } from "../src/classify.ts";

const c = (subject: string, category = "", priority = "normal", body = "") =>
  classify({ subject, body, category, priority });

test("a dispute marked low by the helpdesk is raised to high", () => {
  const r = c("Dispute a charge", "charge_dispute", "low");
  expect(r.priority).toBe("high");
  expect(r.helpdeskPriority).toBe("low");
  expect(r.needsHuman).toBe(true);
});

test.each([
  ["account_access", "high"], ["identity_verification", "high"], ["transfer_failed_pending", "high"],
  ["card_lost_stolen", "urgent"], ["fees", "low"], ["general_question", "low"],
])("floor for %s with helpdesk priority low -> %s", (category, expected) => {
  expect(c("Hello", category, "low").priority).toBe(expected);
});

test("the helpdesk can raise a priority above the floor", () => {
  expect(c("Question", "fees", "high").priority).toBe("high");
});

test("helpdesk category wins over keywords when it is valid", () => {
  const r = c("My transfer failed", "app_bug");
  expect([r.category, r.categorySource]).toEqual(["app_bug", "helpdesk"]);
});

test("no or unknown category: the keyword safety net decides, else general question", () => {
  expect(c("My transfer failed", "").category).toBe("transfer_failed_pending");
  expect(c("Me cobraron dos veces", "billing").category).toBe("charge_dispute");
  expect(c("Can I add a user?", "").category).toBe("general_question");
  expect(c("Can I add a user?", "").categorySource).toBe("default");
});

test("category values are read in English, Spanish or as ids", () => {
  expect(categoryFromHelpdesk("Charge dispute")).toBe("charge_dispute");
  expect(categoryFromHelpdesk("Disputa de cargo")).toBe("charge_dispute");
  expect(categoryFromHelpdesk("verificacion de identidad")).toBe("identity_verification");
  expect(categoryFromHelpdesk("tax-forms")).toBe("tax_forms");
  expect(categoryFromHelpdesk("billing")).toBe("");
});

test("priority values from Zendesk, Freshdesk and Spanish labels", () => {
  expect(["low", "1", "Baja"].map(priorityFromHelpdesk)).toEqual(["low", "low", "low"]);
  expect(["Medium", "2", "media", "normal"].map(priorityFromHelpdesk)).toEqual(["normal", "normal", "normal", "normal"]);
  expect(["4", "Urgente", "URGENT"].map(priorityFromHelpdesk)).toEqual(["urgent", "urgent", "urgent"]);
  expect(priorityFromHelpdesk("whatever")).toBe("normal");
});

test("needs a human: money, fraud, disputes, access yes; app bug and general question no", () => {
  expect(c("x", "fees").needsHuman).toBe(true);
  expect(c("x", "app_bug").needsHuman).toBe(false);
  expect(c("x", "general_question").needsHuman).toBe(false);
  expect(c("my card was stolen", "general_question").needsHuman).toBe(true); // urgent
});

test("the body counts too (an update can make a ticket urgent)", () => {
  const r = c("Question about my card", "general_question", "normal", "Update: I think my card was stolen");
  expect([r.priority, r.urgentRule, r.category]).toEqual(["urgent", "card_lost_stolen", "general_question"]);
});
