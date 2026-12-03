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
        // El enlace corto que recibe el cliente con su hoja en PDF.
        source: "/h/:token",
        destination: `${process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001"}/hoja-publica/:token`,
      },
    ];
  },
};

export default nextConfig;
