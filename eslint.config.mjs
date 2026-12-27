import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";
export default [
  ...next,
  ...ts,
  { settings: { next: { rootDir: "apps/web/" } } },
  { ignores: ["**/.next/**", "apps/web/public/**", "**/next-env.d.ts"] },
];
