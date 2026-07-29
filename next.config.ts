import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
  // Los tres módulos pasaron a vivir dentro de /portales/seguros/.
  // El comodín :path* cubre también la ruta base, así que /portales/reclamos
  // y /portales/reclamos/<id> quedan ambos atendidos.
  async redirects() {
    return [
      {
        source: "/portales/reclamos/:path*",
        destination: "/portales/seguros/reclamos/:path*",
        permanent: true,
      },
      {
        source: "/portales/polizas/:path*",
        destination: "/portales/seguros/polizas/:path*",
        permanent: true,
      },
      {
        source: "/portales/ordenes-trabajo/:path*",
        destination: "/portales/seguros/ordenes-trabajo/:path*",
        permanent: true,
      },
    ]
  },
};

export default nextConfig;
