import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Next 16.3 escribe AGENTS.md y CLAUDE.md en la raíz en cada `next dev` (default true). Solo lo
  // lee el servidor de desarrollo (server/lib/start-server.js): el build de producción no cambia.
  agentRules: false,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
  // Cabeceras de seguridad globales (auditoría 2026-08-17, hallazgo M1).
  // Nota: una Content-Security-Policy estricta requiere un pase de pruebas
  // aparte (nonces para los scripts inline de Next) y queda como follow-up.
  async headers() {
    const securityHeaders = [
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ]
    return [{ source: "/:path*", headers: securityHeaders }]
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
