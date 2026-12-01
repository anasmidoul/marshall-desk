import "dotenv/config";
import { defineConfig } from "prisma/config";

// The CLI (migrations, introspection) uses the direct, unpooled connection.
// The runtime client uses the pooled DATABASE_URL via the Neon adapter (src/client.ts).
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DIRECT_URL"],
  },
});
