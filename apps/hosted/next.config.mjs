import path from "node:path";

const config = {
  output: "export",
  agentRules: false,
  experimental: { agentUpgrade: false },
  devIndicators: false,
  env: { NEXT_PUBLIC_STATIC_DEMO: "1" },
  turbopack: { root: path.resolve(import.meta.dirname, "../..") },
};

export default config;
