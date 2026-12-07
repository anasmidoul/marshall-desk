import { contract } from "@milo/contract";
import { implement } from "@orpc/server";

import type { InitialContext } from "./context";

export const base = implement(contract).$context<InitialContext>();
