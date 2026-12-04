import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // React Compiler advice added in Next 16's lint set. The code predates these rules and
      // works; they're kept visible as warnings to fix over time rather than failing lint.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/static-components": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      // Pages Router rule; this site uses the App Router, where plain <a> full reloads are deliberate.
      "@next/next/no-html-link-for-pages": "off",
    },
  },
  {
    files: ["tailwind.config.ts", "*.config.{js,mjs,ts}"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  globalIgnores([".next/**", ".next-dev/**", ".next-*/**", "out/**", "build/**", "next-env.d.ts", "public/**", "prisma/**"]),
]);
