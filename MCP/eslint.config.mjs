import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["build/**", "release/**", "node_modules/**"] },
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // Standard output carries only protocol messages.
    files: ["src/**/*.mts"],
    rules: { "no-console": ["error", { allow: ["error"] }] },
  },
);
