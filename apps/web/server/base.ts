import { contract } from "@marshal-desk/contract";
import { implement } from "@orpc/server";

import type { InitialContext } from "./context";

export const base = implement(contract).$context<InitialContext>();
