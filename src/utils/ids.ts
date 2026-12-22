import { randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { BadRequestError } from "./errors.js";

export function isValidObjectId(value: string): boolean {
  return ObjectId.isValid(value) && new ObjectId(value).toString() === value;
}

export function toObjectId(value: string, label = "ID"): ObjectId {
  if (!isValidObjectId(value)) {
    throw new BadRequestError(`Invalid ${label} format`);
  }
  return new ObjectId(value);
}

export function paramStr(value: string | string[] | undefined, label = "parameter"): string {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }
  if (Array.isArray(value) && typeof value[0] === "string" && value[0].trim().length > 0) {
    return value[0].trim();
  }
  throw new BadRequestError(`Missing ${label}`);
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function generateBookingCode(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = randomBytes(3).toString("hex").toUpperCase();
  return `CAT-${datePart}-${randPart}`;
}

export function generateTranId(bookingCode: string): string {
  const randPart = randomBytes(4).toString("hex").toUpperCase();
  return `TXN-${bookingCode}-${Date.now()}-${randPart}`;
}
