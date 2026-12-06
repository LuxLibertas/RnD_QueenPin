import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  {
    // .claude/ holds agent worktrees: full repo copies, often with their own .next/ build.
    ignores: ["**/.next/**", "node_modules/**", "data/**", "next-env.d.ts", "migrations/**", ".claude/**"],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      // App Router project: this rule only applies to a pages/ directory.
      "@next/next/no-html-link-for-pages": "off",
    },
  },
  {
    // Derived logic must stay pure: no database, framework or Node I/O.
    files: ["src/domain/**/*.ts"],
    ignores: ["src/domain/**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@/server/*", "@/app/*", "@/ui/*"], message: "src/domain must stay pure." },
            { group: ["react", "react-dom", "next", "next/*"], message: "src/domain must stay pure." },
            { group: ["better-sqlite3", "drizzle-orm", "drizzle-orm/*"], message: "src/domain must stay pure." },
            { group: ["node:*", "fs", "path"], message: "src/domain must stay pure." },
          ],
        },
      ],
    },
  },
  {
    // Screens read through src/server/queries and write through src/server/services.
    files: ["src/app/**/*.{ts,tsx}", "src/ui/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["better-sqlite3", "drizzle-orm", "drizzle-orm/*"], message: "Use src/server/queries or services." },
          ],
        },
      ],
    },
  },
];

export default eslintConfig;
