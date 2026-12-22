import { describe, expect, it } from "vitest";
import {
  assertValidBookingTransition,
  calculateBookingTotal,
} from "../src/modules/bookings/bookings.service.js";
import { BadRequestError, ConflictError, ForbiddenError } from "../src/utils/errors.js";

describe("Booking pricing & lifecycle state machine", () => {
  it("calculates server-authoritative booking totals accurately", () => {
    expect(calculateBookingTotal(850, 120)).toBe(102000);
    expect(calculateBookingTotal(499.5, 3)).toBe(1498.5);
    expect(() => calculateBookingTotal(0, 50)).toThrow(BadRequestError);
    expect(() => calculateBookingTotal(500, 0)).toThrow(BadRequestError);
    expect(() => calculateBookingTotal(500, 12.5)).toThrow(BadRequestError);
  });

  it("allows valid sequential lifecycle transitions for manager/admin", () => {
    expect(() => assertValidBookingTransition("Pending", "Confirmed", "manager")).not.toThrow();
    expect(() => assertValidBookingTransition("Confirmed", "Preparation", "manager")).not.toThrow();
    expect(() => assertValidBookingTransition("Preparation", "In Progress", "manager")).not.toThrow();
    expect(() => assertValidBookingTransition("In Progress", "Completed", "manager")).not.toThrow();
    expect(() => assertValidBookingTransition("Pending", "Rejected", "manager")).not.toThrow();
  });

  it("allows customer to cancel only Pending bookings", () => {
    expect(() => assertValidBookingTransition("Pending", "Cancelled", "customer")).not.toThrow();
    expect(() => assertValidBookingTransition("Confirmed", "Cancelled", "customer")).toThrow(
      ConflictError
    );
  });

  it("blocks invalid stage skips and terminal state changes", () => {
    expect(() => assertValidBookingTransition("Pending", "Completed", "manager")).toThrow(
      ConflictError
    );
    expect(() => assertValidBookingTransition("Completed", "In Progress", "admin")).toThrow(
      ConflictError
    );
    expect(() => assertValidBookingTransition("Rejected", "Confirmed", "admin")).toThrow(
      ConflictError
    );
  });

  it("enforces role permissions on transitions", () => {
    expect(() => assertValidBookingTransition("Pending", "Confirmed", "customer")).toThrow(
      ForbiddenError
    );
    expect(() => assertValidBookingTransition("Pending", "Cancelled", "manager")).toThrow(
      ForbiddenError
    );
  });
});
