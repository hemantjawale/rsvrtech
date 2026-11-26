import { test } from "node:test";
import assert from "node:assert/strict";
import { validDob, profileSchema, phoneSchema, otpSchema, surnameSchema, emailSchema, normalizePhoneInput } from "../src/lib/validation";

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

test("names reject numbers and symbols while preserving international names", () => {
  for (const name of ["Sharma123", "@Singh", "-Smith", "Smith-", "John_Doe", "123", " "]) {
    assert.equal(surnameSchema.safeParse(name).success, false, name);
  }
  for (const name of ["शर्मा", "D’Souza", "O'Neill", "Smith-Jones", "De Silva", "José", "王"]) {
    assert.equal(surnameSchema.safeParse(name).success, true, name);
  }
});

test("email needs @ and a complete domain without restricting legitimate suffixes", () => {
  for (const email of ["example.com", "a@localhost", "a@domain.", "a@@example.com", "a b@example.com", "@example.com"]) {
    assert.equal(emailSchema.safeParse(email).success, false, email);
  }
  for (const email of ["a@example.com", "a@example.co", "a@example.in", "a@example.co.uk"]) {
    assert.equal(emailSchema.safeParse(email).success, true, email);
  }
});

test("Indian number length is enforced in the UI and server schema", () => {
  assert.equal(normalizePhoneInput("98765 43210999", "91"), "9876543210");
  assert.equal(normalizePhoneInput("98ab76", "91"), "9876");
  assert.equal(phoneSchema.safeParse("+91987654321").success, false);
  assert.equal(phoneSchema.safeParse("+9198765432100").success, false);
  assert.equal(phoneSchema.safeParse("+919876543210").success, true);
  assert.equal(phoneSchema.safeParse("+442079460958").success, true);
});
