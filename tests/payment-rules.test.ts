import { describe, expect, it } from "vitest";
import { assertPaymentEligibility } from "../src/modules/payments/payments.service.js";
import { BadRequestError, ConflictError, ForbiddenError } from "../src/utils/errors.js";

describe("Payment eligibility rules", () => {
  it("allows full payment only for the booking owner once Completed and unpaid", () => {
    expect(() =>
      assertPaymentEligibility(
        {
          customerId: "cust_1",
          status: "Completed",
          paymentStatus: "unpaid",
          totalAmount: 45000,
        },
        "cust_1"
      )
    ).not.toThrow();
  });

  it("rejects payment before Completed status", () => {
    for (const status of [
      "Pending",
      "Confirmed",
      "Preparation",
      "In Progress",
      "Rejected",
      "Cancelled",
    ] as const) {
      expect(() =>
        assertPaymentEligibility(
          {
            customerId: "cust_1",
            status,
            paymentStatus: "unpaid",
            totalAmount: 45000,
          },
          "cust_1"
        )
      ).toThrow(BadRequestError);
    }
  });

  it("prevents duplicate payment when booking is already paid", () => {
    expect(() =>
      assertPaymentEligibility(
        {
          customerId: "cust_1",
          status: "Completed",
          paymentStatus: "paid",
          totalAmount: 45000,
        },
        "cust_1"
      )
    ).toThrow(ConflictError);
  });

  it("prevents non-owners from paying for someone else's booking", () => {
    expect(() =>
      assertPaymentEligibility(
        {
          customerId: "cust_1",
          status: "Completed",
          paymentStatus: "unpaid",
          totalAmount: 45000,
        },
        "cust_2"
      )
    ).toThrow(ForbiddenError);
  });
});
