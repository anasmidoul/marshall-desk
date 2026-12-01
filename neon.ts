import { defineConfig } from "@neon/config/v1";

// Neon Auth settings (sign-in methods, plugins, OAuth, trusted domains) can't be
// declared here. Check and change them per docs/NEON-AUTH.md.
export default defineConfig({
  auth: true,
});
