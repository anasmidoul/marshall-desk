import type { ComponentProps } from "react";

import { Input } from "@/components/ui/input";

/** Six-digit one-time code field: numeric keyboard, OS code autofill, spaced digits. */
export function OtpInput(props: ComponentProps<typeof Input>) {
  return (
    <Input
      type="text"
      variant="otp"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="\d{6}"
      maxLength={6}
      placeholder="123456"
      {...props}
    />
  );
}
