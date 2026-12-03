"use client";

import { REGEXP_ONLY_DIGITS } from "input-otp";
import type { Ref } from "react";

import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "@/components/ui/input-otp";

type OtpInputProps = {
  id: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  ref?: Ref<HTMLInputElement>;
  autoFocus?: boolean;
  disabled?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

/**
 * The six-digit one-time code: shadcn's InputOTP (3 + 3 slots), digits only,
 * numeric keyboard and OS code autofill. A pasted "123 456" keeps its digits.
 * Use through react-hook-form's `Controller` (it reports a string, not an event).
 */
export function OtpInput({ "aria-invalid": invalid, ...props }: OtpInputProps) {
  const slots = (indexes: number[]) =>
    indexes.map((index) => (
      <InputOTPSlot key={index} index={index} aria-invalid={invalid} />
    ));
  return (
    <InputOTP
      maxLength={6}
      size="form"
      pattern={REGEXP_ONLY_DIGITS}
      inputMode="numeric"
      autoComplete="one-time-code"
      pasteTransformer={(text) => text.replace(/\D/g, "")}
      aria-invalid={invalid}
      {...props}
    >
      <InputOTPGroup>{slots([0, 1, 2])}</InputOTPGroup>
      <InputOTPSeparator />
      <InputOTPGroup>{slots([3, 4, 5])}</InputOTPGroup>
    </InputOTP>
  );
}
