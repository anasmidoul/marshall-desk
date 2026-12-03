"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { OTPInput, OTPInputContext } from "input-otp";
import { MinusIcon } from "lucide-react";

const inputOTPContainerVariants = cva(
  "cn-input-otp flex items-center has-disabled:opacity-50",
  {
    variants: { size: { default: "", form: "w-full gap-1.5" } },
    defaultVariants: { size: "default" },
  },
);

const inputOTPGroupVariants = cva("flex items-center rounded-lg", {
  variants: {
    size: {
      default:
        "has-aria-invalid:border-destructive has-aria-invalid:ring-3 has-aria-invalid:ring-destructive/20 dark:has-aria-invalid:ring-destructive/40",
      // Separate boxes: each slot carries its own error ring.
      form: "flex-1 gap-1.5",
    },
  },
  defaultVariants: { size: "default" },
});

const inputOTPSlotVariants = cva(
  "relative flex items-center justify-center border-input transition-all outline-none aria-invalid:border-destructive data-[active=true]:z-10 data-[active=true]:border-ring data-[active=true]:ring-3 data-[active=true]:ring-ring/50 data-[active=true]:aria-invalid:border-destructive data-[active=true]:aria-invalid:ring-destructive/20 dark:bg-input/30 dark:data-[active=true]:aria-invalid:ring-destructive/40",
  {
    variants: {
      size: {
        default:
          "size-8 border-y border-r text-sm first:rounded-l-lg first:border-l last:rounded-r-lg",
        // Auth forms: 40 px high boxes that share the field's width.
        form: "h-10 min-w-0 flex-1 rounded-lg border text-base aria-invalid:ring-3 aria-invalid:ring-destructive/20",
      },
    },
    defaultVariants: { size: "default" },
  },
);

/** Set once on `InputOTP`; its groups and slots follow. */
const InputOTPSizeContext =
  React.createContext<VariantProps<typeof inputOTPContainerVariants>["size"]>(
    "default",
  );

function InputOTP({
  className,
  containerClassName,
  size = "default",
  ...props
}: Omit<React.ComponentProps<typeof OTPInput>, "size"> & {
  containerClassName?: string;
} & VariantProps<typeof inputOTPContainerVariants>) {
  return (
    <InputOTPSizeContext value={size}>
      <OTPInput
        data-slot="input-otp"
        containerClassName={cn(
          inputOTPContainerVariants({ size }),
          containerClassName,
        )}
        spellCheck={false}
        className={cn("disabled:cursor-not-allowed", className)}
        {...(props as React.ComponentProps<typeof OTPInput>)}
      />
    </InputOTPSizeContext>
  );
}

function InputOTPGroup({ className, ...props }: React.ComponentProps<"div">) {
  const size = React.useContext(InputOTPSizeContext);
  return (
    <div
      data-slot="input-otp-group"
      className={cn(inputOTPGroupVariants({ size }), className)}
      {...props}
    />
  );
}

function InputOTPSlot({
  index,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  index: number;
}) {
  const size = React.useContext(InputOTPSizeContext);
  const inputOTPContext = React.useContext(OTPInputContext);
  const { char, hasFakeCaret, isActive } = inputOTPContext?.slots[index] ?? {};

  return (
    <div
      data-slot="input-otp-slot"
      data-active={isActive}
      className={cn(inputOTPSlotVariants({ size }), className)}
      {...props}
    >
      {char}
      {hasFakeCaret && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-4 w-px animate-caret-blink bg-foreground duration-1000" />
        </div>
      )}
    </div>
  );
}

function InputOTPSeparator({ ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-otp-separator"
      className="flex items-center [&_svg:not([class*='size-'])]:size-4"
      role="separator"
      {...props}
    >
      <MinusIcon />
    </div>
  );
}

export { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator };
