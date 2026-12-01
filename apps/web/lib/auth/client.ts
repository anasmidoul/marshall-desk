"use client";

import { createAuthClient } from "@neon/auth/next";

/** Browser auth client. Requests go to this app's /api/auth proxy. */
export const authClient = createAuthClient();
