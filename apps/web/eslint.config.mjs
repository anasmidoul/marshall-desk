import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const UNSCOPED_MESSAGE =
  "Unscoped Prisma is for migrations, scripts and the auto-close cron. Use the workspace-scoped client from oRPC middleware.";
const INTERNAL_MESSAGE =
  "Import from @marshal-desk/db; the generated client and the Prisma adapter are internal to packages/db.";
const INGEST_ONLY_MESSAGE =
  "findKnowledgeSourceByObjectKey belongs to the ingestion function (functions/ingest); the app gets the workspace from membership or the visitor JWT.";
const SERVER_ONLY_MESSAGE =
  "Database access belongs in server/ (oRPC middleware and procedures). Call a procedure instead.";

/** `no-restricted-imports` options; `serverOnly` also restricts the db entry points to server/ and tests/. */
function dbImports(serverOnly) {
  return {
    paths: [
      { name: "@marshal-desk/db/unscoped", message: UNSCOPED_MESSAGE },
      // Nowhere in the app, server/ and tests/ included.
      {
        name: "@marshal-desk/db",
        importNames: ["findKnowledgeSourceByObjectKey"],
        message: INGEST_ONLY_MESSAGE,
      },
      ...(serverOnly
        ? [
            {
              name: "@marshal-desk/db",
              importNames: [
                "createWorkspaceDb",
                "findMembershipByUserId",
                "createWorkspaceForOwner",
                "findPublicWidgetByKey",
              ],
              message: SERVER_ONLY_MESSAGE,
            },
          ]
        : []),
    ],
    patterns: [
      {
        group: ["@prisma/client", "@prisma/client/*"],
        message:
          "Import from @marshal-desk/db; procedures get the workspace-scoped client from middleware.",
      },
      {
        group: ["@prisma/adapter-neon", "@prisma/adapter-neon/*"],
        message: INTERNAL_MESSAGE,
      },
      {
        group: ["**/generated/prisma", "**/generated/prisma/**"],
        message: INTERNAL_MESSAGE,
      },
      {
        group: ["**/packages/db", "**/packages/db/**"],
        message: "Import from @marshal-desk/db, not by path.",
      },
      {
        group: ["@marshal-desk/db/*", "!@marshal-desk/db/unscoped"],
        message: "Only the @marshal-desk/db entry point is public.",
      },
    ],
  };
}

/** Dynamic `import()` of the same modules (no-restricted-imports only sees static imports). */
const dynamicDbImports = [
  {
    selector:
      "ImportExpression[source.value=/^@marshal-desk\\/db\\/unscoped$|packages\\/db|generated\\/prisma|^@prisma\\/(client|adapter-neon)/]",
    message: UNSCOPED_MESSAGE,
  },
  {
    selector: "ImportExpression[source.type!='Literal']",
    message:
      "Use a static import or a string literal so the database import rules can check it.",
  },
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    // Workspace isolation (ADR 0005): the app reaches the database only
    // through the workspace-scoped client and helpers of @marshal-desk/db.
    rules: {
      "no-restricted-imports": ["error", dbImports(false)],
      "no-restricted-syntax": ["error", ...dynamicDbImports],
    },
  },
  {
    // The database entry points are for oRPC middleware, procedures and tests.
    // Everything else (pages, components, lib) calls procedures instead.
    ignores: ["server/**", "tests/**"],
    rules: {
      "no-restricted-imports": ["error", dbImports(true)],
      "no-restricted-syntax": [
        "error",
        ...dynamicDbImports,
        {
          selector: "ImportExpression[source.value='@marshal-desk/db']",
          message: SERVER_ONLY_MESSAGE,
        },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "public/widget.js",
  ]),
]);

export default eslintConfig;
