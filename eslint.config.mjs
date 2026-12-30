import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

const config = [
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts", ".local/**", "test-results/**", "playwright-report/**"] },
  ...next,
  ...typescript,
  { rules: { "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }], "no-console": ["error", { allow: ["info", "warn", "error"] }] } },
  { files: ["scripts/**", "tests/**"], rules: { "no-console": "off" } },
];
export default config;
