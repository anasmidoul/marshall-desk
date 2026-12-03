import { z } from "zod";

export const emailSchema = z
  .string()
  .trim()
  .min(1, "Enter your email address.")
  .pipe(z.email("Enter a valid email address."));

export const newPasswordSchema = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(128, "Use at most 128 characters.");

export const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Enter the 6-digit code from the email.");

export const signInSchema = z.object({
  email: emailSchema,
  // Every password is 8–128 characters (Neon Auth's limits), so anything else can't match.
  password: z
    .string()
    .min(1, { message: "Enter your password.", abort: true })
    .min(8, "Passwords are at least 8 characters.")
    .max(128, "Passwords are at most 128 characters."),
});

export const signUpSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name.")
    .max(80, "Use at most 80 characters."),
  email: emailSchema,
  password: newPasswordSchema,
});

export const emailOnlySchema = z.object({ email: emailSchema });

export const verifyEmailSchema = z.object({
  email: emailSchema,
  otp: otpSchema,
});

/** Password reset, step 2: the code. */
export const resetCodeSchema = z.object({ otp: otpSchema });

/** Password reset, step 3: the new password. */
export const choosePasswordSchema = z
  .object({
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, "Repeat the new password."),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: "The passwords don't match.",
    path: ["confirmPassword"],
  });

/** `/auth/verify-email?email=…` and friends. */
export function withEmail(path: string, email: string) {
  return `${path}?${new URLSearchParams({ email }).toString()}`;
}

/** Absolute URL on this origin; OAuth and magic-link callbacks leave the app's domain. */
export function absoluteUrl(path: string) {
  return new URL(path, window.location.origin).href;
}
