import { z } from "zod";

// Use calendar validation as well as a format check: February 31 must not pass.
export function validDob(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    && value <= new Date().toISOString().slice(0, 10) && value >= "1900-01-01";
}
export const profileSchema = z.object({
  surname: z.string().trim().min(1, "Enter your surname.").max(80, "Use 80 characters or fewer."),
  dob: z.string().refine(validDob, "Enter a valid date of birth, from 1900 to today."),
});
export const emailSchema = z.email("Enter a valid email address.").max(254);
export const phoneSchema = z.string().regex(/^\+[1-9]\d{7,14}$/, "Enter your phone number with its country code.");
export const otpSchema = z.string().regex(/^\d{6}$/, "Enter all 6 digits of your code.");
