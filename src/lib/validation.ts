import { z } from "zod";

// Use calendar validation as well as a format check: February 31 must not pass.
export function validDob(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    && value <= new Date().toISOString().slice(0, 10) && value >= "1900-01-01";
}
// Unicode letters/marks support Indian scripts and accented names. Separators must be between name parts.
export const surnameSchema = z.string().trim().min(1, "Enter your surname.")
  .max(80, "Use 80 characters or fewer.")
  .regex(/^[\p{L}][\p{L}\p{M}]*(?:[ '\u2019-][\p{L}][\p{L}\p{M}]*)*$/u,
    "Use letters only, with spaces, hyphens or apostrophes between name parts. Numbers and other symbols are not allowed.");
export const profileSchema = z.object({
  surname: surnameSchema,
  dob: z.string().refine(validDob, "Enter a valid date of birth, from 1900 to today."),
});
export const emailSchema = z.email("Enter an email with @ and a complete domain, such as name@example.com or name@example.co.").max(254, "Use an email address of 254 characters or fewer.");
export const phoneSchema = z.string().regex(/^\+[1-9]\d{7,14}$/, "Enter your phone number with its country code.")
  .refine(phone => !phone.startsWith("+91") || /^\+91\d{10}$/.test(phone),
    "Indian phone numbers must contain exactly 10 digits after +91.");

// Keep national-number entry digit-only and cap Indian numbers before they reach React state.
export function normalizePhoneInput(value: string, country: string) {
  return value.replace(/\D/g, "").slice(0, country === "91" ? 10 : 15 - country.length);
}
export const otpSchema = z.string().regex(/^\d{6}$/, "Enter all 6 digits of your code.");
