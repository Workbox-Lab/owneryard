import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: [
    "@tallyhand/ui-library",
    "@tallyhand/web-ui",
    "@tallyhand/server-app",
    "@tallyhand/config",
    "@tallyhand/country-za",
    "@openuidev/react-lang",
  ],
};

export default nextConfig;
