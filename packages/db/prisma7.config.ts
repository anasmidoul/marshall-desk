import "dotenv/config";
import { defineConfig } from "prisma/config";

// The CLI (migrations, introspection) uses the direct, unpooled connection.
// The runtime client uses the pooled DATABASE_URL via the Neon adapter (src/client.ts).
//
// `prisma generate --sql` (TypedSQL) also needs a database: it describes each
// query in prisma/sql. Where only the app role's DATABASE_URL exists (a
// Vercel build), that is used instead; migrations then fail on permissions,
// which is the intended outcome there.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DIRECT_URL"] ?? process.env["DATABASE_URL"],
  },
});
