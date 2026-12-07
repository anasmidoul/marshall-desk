import { defineConfig } from "@neon/config/v1";

// Neon Auth settings (sign-in methods, plugins, OAuth, trusted domains) can't be
// declared here. Check and change them per docs/NEON-AUTH.md.
export default defineConfig({
  auth: true,
  // uploads: private (knowledge files, later attachments).
  // user-profile-images: public_read (agent avatars).
  // Both exist already; deploy skips declared buckets that exist.
  buckets: { uploads: {}, "user-profile-images": { access: "public_read" } },
  functions: {
    ingest: {
      name: "Knowledge ingestion",
      source: "./functions/ingest/index.ts",
      env: {
        DATABASE_URL: { value: process.env["DATABASE_URL"], required: true },
        OPENAI_API_KEY: {
          value: process.env["OPENAI_API_KEY"],
          required: true,
        },
        REALTIME_PUBLISH_URL: {
          value: process.env["REALTIME_PUBLISH_URL"],
          required: true,
        },
        REALTIME_PUBLISH_SECRET: {
          value: process.env["REALTIME_PUBLISH_SECRET"],
          required: true,
        },
      },
    },
  },
  triggers: {
    "knowledge-object-created": {
      type: "storage_object_created",
      function: "ingest",
      bucket: "uploads",
      prefix: "knowledge/",
    },
  },
});
