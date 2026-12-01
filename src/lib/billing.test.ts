import test from "node:test";
import assert from "node:assert/strict";
import {
  MANUAL_BANK_ACCOUNT,
  computeManualPaymentAmount,
  computeSubscriptionPeriodEnd,
  validateManualPaymentInput,
  validatePasswordInput,
} from "./billing.ts";

test("manual bank account matches Datame Solution Technologies Moniepoint MFB", () => {
  assert.equal(MANUAL_BANK_ACCOUNT.bankName, "Moniepoint MFB");
  assert.equal(MANUAL_BANK_ACCOUNT.accountName, "Datame Solution Technologies");
  assert.equal(MANUAL_BANK_ACCOUNT.accountNumber, "6497468351");
});

test("computeManualPaymentAmount calculates authoritative NGN totals", () => {
  const proMonthly = computeManualPaymentAmount("business_pro", "monthly");
  assert.equal(proMonthly.ok, true);
  if (proMonthly.ok) assert.equal(proMonthly.amountNgn, 7500);

  const proAnnual = computeManualPaymentAmount("business_pro", "annual");
  assert.equal(proAnnual.ok, true);
  if (proAnnual.ok) assert.equal(proAnnual.amountNgn, 75000);

  assert.equal(computeManualPaymentAmount("free", "monthly").ok, false);
  assert.equal(computeManualPaymentAmount("enterprise", "monthly").ok, false);
  assert.equal(computeManualPaymentAmount("unknown_plan", "monthly").ok, false);
  assert.equal(computeManualPaymentAmount("personal_pro", "weekly").ok, false);
});

test("validateManualPaymentInput validates senderName and transferReference", () => {
  const valid = validateManualPaymentInput({
    planCode: "personal_pro",
    billingCycle: "monthly",
    senderName: "Chidi Okafor",
    transferReference: "MON-2026-9918",
    note: "Transferred from mobile app",
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.amountNgn, 2500);
    assert.equal(valid.senderName, "Chidi Okafor");
    assert.equal(valid.transferReference, "MON-2026-9918");
  }

  assert.equal(
    validateManualPaymentInput({
      planCode: "personal_pro",
      billingCycle: "monthly",
      senderName: "A",
      transferReference: "MON-1234",
    }).ok,
    false
  );

  assert.equal(
    validateManualPaymentInput({
      planCode: "personal_pro",
      billingCycle: "monthly",
      senderName: "Chidi Okafor",
      transferReference: "12",
    }).ok,
    false
  );
});

test("computeSubscriptionPeriodEnd adds 30 days for monthly and 365 days for annual", () => {
  const base = new Date("2026-01-01T00:00:00.000Z");
  const monthly = computeSubscriptionPeriodEnd("monthly", base);
  const annual = computeSubscriptionPeriodEnd("annual", base);
  assert.equal(monthly.toISOString(), "2026-01-31T00:00:00.000Z");
  assert.equal(annual.toISOString(), "2027-01-01T00:00:00.000Z");
});

test("validatePasswordInput enforces 6..128 character bounds", () => {
  assert.equal(validatePasswordInput("12345").ok, false);
  assert.equal(validatePasswordInput("123456").ok, true);
  assert.equal(validatePasswordInput("a".repeat(129)).ok, false);
  assert.equal(validatePasswordInput(123456).ok, false);
});
