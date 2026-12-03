import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_REMINDER_TEMPLATES,
  buildReminderPreview,
  getTemplateForBusiness,
  renderCustomerReminder,
  renderReminder,
  serializeBusinessTemplates,
  validateRenderedReminder,
  validateTemplateSyntax,
} from "./reminders.js";
import { buildBusinessUpdate } from "./ops.js";

const BASE_BUSINESS = {
  id: "biz-rem-01",
  name: "Old Gadgets Store",
  kind: "Retail",
  currency: "NGN",
  paymentDetails: "Moniepoint 6497468351 (Old Gadgets Store)",
  updatedAt: 1000,
  deleted: 0,
};

const CUSTOMER = {
  id: "cust-rem-01",
  name: "Chinedu Okafor",
  phone: "+2348012345678",
  email: "chinedu@example.com",
};

const fmt = (m) => `₦${(m / 100).toLocaleString("en-NG")}`;

test("buildBusinessUpdate trims and validates business name, payment details, and custom WhatsApp templates", () => {
  const emptyName = buildBusinessUpdate(BASE_BUSINESS, { name: "   " });
  assert.equal(emptyName.ok, false);
  assert.match(emptyName.error, /cannot be empty/i);

  const badTpl = buildBusinessUpdate(BASE_BUSINESS, {
    reminderTemplates: { overdue: "Hello {unknown_tag}" },
  });
  assert.equal(badTpl.ok, false);
  assert.match(badTpl.error, /Unknown placeholder/);

  const updated = buildBusinessUpdate(BASE_BUSINESS, {
    name: "  Apex Electronics Ltd  ",
    paymentDetails: "  Zenith Bank 1020304050  ",
    reminderTemplates: {
      overdue: "Hi {customer_name}, {business_name} reminds you of {amount_due} (total {outstanding_balance}) due {due_date}. Pay via {payment_details}.",
    },
  });
  assert.equal(updated.ok, true);
  const rec = updated.records[0].record;
  assert.equal(rec.name, "Apex Electronics Ltd");
  assert.equal(rec.paymentDetails, "Zenith Bank 1020304050");
  assert.ok(rec.reminderTemplates);
  assert.equal(getTemplateForBusiness(rec, "overdue").isCustom, true);
  assert.equal(getTemplateForBusiness(rec, "due_today").isCustom, false);
});

test("validateTemplateSyntax catches malformed braces, empty templates, and unknown placeholders", () => {
  assert.equal(validateTemplateSyntax("").ok, false);
  assert.equal(validateTemplateSyntax("Hi {customer_name").ok, false);
  assert.equal(validateTemplateSyntax("Hi customer_name}").ok, false);
  assert.equal(validateTemplateSyntax("Hi {}").ok, false);
  assert.equal(validateTemplateSyntax("Hi {{customer_name}}").ok, false);

  const unknown = validateTemplateSyntax("Hi {customer_name}, pay {mystery_field} now");
  assert.equal(unknown.ok, false);
  assert.match(unknown.errors[0], /mystery_field/);

  const valid = validateTemplateSyntax(DEFAULT_REMINDER_TEMPLATES.overdue);
  assert.equal(valid.ok, true);
  assert.deepEqual(
    valid.tokens.sort(),
    ["amount_due", "business_name", "customer_name", "due_date", "outstanding_balance", "payment_details"]
  );
});

test("buildReminderPreview renders dynamic placeholders with updated business name, payment details, and restores defaults cleanly", () => {
  const updatedBiz = buildBusinessUpdate(BASE_BUSINESS, {
    name: "Apex Electronics Ltd",
    paymentDetails: "Zenith Bank 1020304050",
    reminderTemplates: {
      overdue:
        "Dear {customer_name}, {business_name} notes {amount_due} due on {due_date}. Total balance: {outstanding_balance}. Transfer to {payment_details}.",
    },
  }).records[0].record;

  const state = {
    id: "ob-1",
    customerId: CUSTOMER.id,
    kind: "credit_sale",
    status: "overdue",
    daysOverdue: 4,
    daysToDue: -4,
    outstandingMinor: 2_500_000,
    dueDate: "2026-11-10T12:00:00.000Z",
  };

  const preview = buildReminderPreview({
    state,
    customer: CUSTOMER,
    business: updatedBiz,
    fmt,
    customerOutstandingMinor: 4_500_000,
  });

  assert.equal(preview.ok, true);
  assert.equal(preview.kind, "overdue");
  assert.equal(preview.isCustomTemplate, true);
  assert.match(preview.text, /Chinedu Okafor/);
  assert.match(preview.text, /Apex Electronics Ltd/);
  assert.match(preview.text, /₦25,000/);
  assert.match(preview.text, /₦45,000/);
  assert.match(preview.text, /10 November 2026/);
  assert.match(preview.text, /Zenith Bank 1020304050/);

  // Restoring default sets reminderTemplates back to null when matching default
  const restored = buildBusinessUpdate(updatedBiz, {
    reminderTemplates: serializeBusinessTemplates({
      overdue: DEFAULT_REMINDER_TEMPLATES.overdue,
    }),
  }).records[0].record;
  assert.equal(restored.reminderTemplates, null);
  assert.equal(getTemplateForBusiness(restored, "overdue").isCustom, false);
  const defaultText = renderReminder({
    state,
    customer: CUSTOMER,
    business: restored,
    fmt,
  });
  assert.match(defaultText, /Apex Electronics Ltd/);
  assert.match(defaultText, /Zenith Bank 1020304050/);
});

test("renderReminder and validateRenderedReminder block messages with missing or broken placeholder values", () => {
  const bizWithoutPayment = {
    ...BASE_BUSINESS,
    name: "Apex Electronics Ltd",
    paymentDetails: "",
    reminderTemplates: JSON.stringify({
      overdue: "Hello {customer_name}, please transfer {amount_due} to {payment_details} today.",
    }),
  };

  const state = {
    id: "ob-2",
    customerId: CUSTOMER.id,
    kind: "cash_loan",
    status: "overdue",
    daysOverdue: 2,
    daysToDue: -2,
    outstandingMinor: 1_500_000,
    dueDate: "2026-11-12T12:00:00.000Z",
  };

  const missingPayPreview = buildReminderPreview({
    state,
    customer: CUSTOMER,
    business: bizWithoutPayment,
    fmt,
  });
  assert.equal(missingPayPreview.ok, false);
  assert.match(missingPayPreview.errors[0], /Payment details are missing/i);

  // Missing customer name blocked
  const missingCustomerPreview = buildReminderPreview({
    state,
    customer: { id: "c-empty", name: "" },
    business: BASE_BUSINESS,
    fmt,
  });
  assert.equal(missingCustomerPreview.ok, false);
  assert.match(missingCustomerPreview.errors[0], /customer name/i);

  // Manual broken edit in preview textarea blocked
  const brokenManual = validateRenderedReminder({
    text: "Hello {customer_name}, please pay NGN 15,000",
  });
  assert.equal(brokenManual.ok, false);
  assert.match(brokenManual.errors[0], /Unresolved placeholder/);

  // Standalone {payment_details} in default template gracefully omits when paymentDetails is absent
  const cleanDefaultNoPay = renderCustomerReminder({
    customer: CUSTOMER,
    obligations: [state],
    sales: [],
    business: { ...BASE_BUSINESS, paymentDetails: "" },
    fmt,
    scope: "total",
    paymentInstructions: "",
  });
  assert.equal(cleanDefaultNoPay.ok, true);
  assert.doesNotMatch(cleanDefaultNoPay.text, /\{|\}|Payment details:/);
});
