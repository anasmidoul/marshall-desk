"use client";

import { EyeIcon, EyeOffIcon } from "lucide-react";
import { type ComponentProps, useState } from "react";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";

import { useResetOnHide } from "./use-reset-on-hide";

/** A password field with a show / hide button inside its right edge. */
export function PasswordInput(
  props: Omit<ComponentProps<typeof InputGroupInput>, "type" | "className">,
) {
  const [visible, setVisible] = useState(false);
  useResetOnHide(() => setVisible(false));
  const Icon = visible ? EyeOffIcon : EyeIcon;

  return (
    <InputGroup variant="form">
      <InputGroupInput {...props} type={visible ? "text" : "password"} />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-sm"
          aria-label={visible ? "Hide password" : "Show password"}
          aria-controls={props.id}
          // Keeps focus and the caret in the field on a pointer click.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setVisible((value) => !value)}
        >
          <Icon aria-hidden />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}
