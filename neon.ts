import { defineConfig } from "@neon/config/v1";

// Neon Auth settings (sign-in methods, plugins, OAuth, trusted domains) can't be
// declared here. Check and change them per docs/NEON-AUTH.md.
export default defineConfig({
  auth: true,
  // uploads: private (knowledge files, later attachments).
  // user-profile-images: public_read (agent avatars).
  // Both exist already; deploy skips declared buckets that exist.
  buckets: { uploads: {}, "user-profile-images": { access: "public_read" } },
});
