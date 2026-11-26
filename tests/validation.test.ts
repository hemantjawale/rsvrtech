import { test } from "node:test";
import assert from "node:assert/strict";
import { validDob, profileSchema, phoneSchema, otpSchema } from "../src/lib/validation";

test("DOB rejects impossible, future, and malformed dates", () => {
  for (const value of ["2023-02-29", "2020-02-31", "2099-01-01", "1899-12-31", "20-1-1", ""]) assert.equal(validDob(value), false, value);
  assert.equal(validDob("2000-02-29"), true);
});
test("profile trims surnames and supports international names", () => {
  assert.deepEqual(profileSchema.parse({ surname: "  O’Neill  ", dob: "2000-01-01" }), { surname: "O’Neill", dob: "2000-01-01" });
  assert.equal(profileSchema.safeParse({ surname: "  ", dob: "2000-01-01" }).success, false);
  assert.equal(profileSchema.safeParse({ surname: "王", dob: "2000-01-01" }).success, true);
});
test("contact and code validation enforce complete inputs", () => {
  assert.equal(phoneSchema.safeParse("+919876543210").success, true);
  assert.equal(phoneSchema.safeParse("9876543210").success, false);
  for (const code of ["12345", "1234567", "abcdef", "12 456"]) assert.equal(otpSchema.safeParse(code).success, false);
  assert.equal(otpSchema.safeParse("012345").success, true);
});
