import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001"}/:path*`,
      },
      {
        // La hoja (PDF o imagen) del enlace que recibe el cliente; la página es app/h/[token].
        source: "/h/:token/:que(pdf|imagen|visto)",
        destination: `${process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001"}/hoja-publica/:token/:que`,
      },
    ];
  },
};

export default nextConfig;
