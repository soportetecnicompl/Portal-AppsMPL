import type { Config } from "tailwindcss";

/**
 * Merlin Design System — mapeo de tokens a Tailwind.
 * Los valores viven en app/globals.css (:root) como variables CSS;
 * aquí solo se les da nombre de utilidad. Un solo lugar para editar colores.
 */
const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-family)"],
      },
      colors: {
        // Brand Blue — color principal de la plataforma
        brand: {
          hover: "rgb(var(--blue-hover) / <alpha-value>)",
          DEFAULT: "rgb(var(--blue-100) / <alpha-value>)",
          100: "rgb(var(--blue-100) / <alpha-value>)",
          80: "rgb(var(--blue-80) / <alpha-value>)",
          60: "rgb(var(--blue-60) / <alpha-value>)",
          50: "rgb(var(--blue-50) / <alpha-value>)",
          40: "rgb(var(--blue-40) / <alpha-value>)",
          30: "rgb(var(--blue-30) / <alpha-value>)",
          20: "rgb(var(--blue-20) / <alpha-value>)",
          10: "rgb(var(--blue-10) / <alpha-value>)",
        },
        // Acento / CTA: Azul Vivo del manual MPL 2026
        accent: {
          hover: "rgb(var(--accent-hover) / <alpha-value>)",
          DEFAULT: "rgb(var(--accent-100) / <alpha-value>)",
          100: "rgb(var(--accent-100) / <alpha-value>)",
          20: "rgb(var(--accent-20) / <alpha-value>)",
          10: "rgb(var(--accent-10) / <alpha-value>)",
        },
        // Coral (alias heredado): solo estados deshabilitados, en gris neutro
        coral: {
          hover: "rgb(var(--coral-hover) / <alpha-value>)",
          DEFAULT: "rgb(var(--coral-100) / <alpha-value>)",
          100: "rgb(var(--coral-100) / <alpha-value>)",
          60: "rgb(var(--coral-60) / <alpha-value>)",
          30: "rgb(var(--coral-30) / <alpha-value>)",
          10: "rgb(var(--coral-10) / <alpha-value>)",
        },
        // Neutrals
        ink: {
          DEFAULT: "rgb(var(--black-100) / <alpha-value>)",
          100: "rgb(var(--black-100) / <alpha-value>)",
          60: "rgb(var(--black-60) / <alpha-value>)",
          40: "rgb(var(--black-40) / <alpha-value>)",
          10: "rgb(var(--black-10) / <alpha-value>)",
          0: "rgb(var(--black-0) / <alpha-value>)",
        },
        page: "rgb(var(--background-page) / <alpha-value>)",
        // Dashboard de desarrollo (components/dashboard-dev): paleta propia, oscura por defecto.
        // Los valores viven en app/globals.css, acotados a .dash-root.
        dash: {
          bg: "rgb(var(--dash-bg) / <alpha-value>)",
          surface: "rgb(var(--dash-surface) / <alpha-value>)",
          "surface-2": "rgb(var(--dash-surface-2) / <alpha-value>)",
          line: "rgb(var(--dash-line) / <alpha-value>)",
          fg: "rgb(var(--dash-fg) / <alpha-value>)",
          muted: "rgb(var(--dash-muted) / <alpha-value>)",
          accent: "rgb(var(--dash-accent) / <alpha-value>)",
          ok: "rgb(var(--dash-ok) / <alpha-value>)",
          warn: "rgb(var(--dash-warn) / <alpha-value>)",
          bad: "rgb(var(--dash-bad) / <alpha-value>)",
        },
        // Semánticos
        error: {
          200: "rgb(var(--error-200) / <alpha-value>)",
          150: "rgb(var(--error-150) / <alpha-value>)",
          100: "rgb(var(--error-100) / <alpha-value>)",
          10: "rgb(var(--error-10) / <alpha-value>)",
          DEFAULT: "rgb(var(--error-150) / <alpha-value>)",
        },
        warning: {
          200: "rgb(var(--warning-200) / <alpha-value>)",
          150: "rgb(var(--warning-150) / <alpha-value>)",
          100: "rgb(var(--warning-100) / <alpha-value>)",
          10: "rgb(var(--warning-10) / <alpha-value>)",
          DEFAULT: "rgb(var(--warning-150) / <alpha-value>)",
        },
        success: {
          200: "rgb(var(--success-200) / <alpha-value>)",
          150: "rgb(var(--success-150) / <alpha-value>)",
          100: "rgb(var(--success-100) / <alpha-value>)",
          10: "rgb(var(--success-10) / <alpha-value>)",
          DEFAULT: "rgb(var(--success-150) / <alpha-value>)",
        },
        info: {
          200: "rgb(var(--info-200) / <alpha-value>)",
          150: "rgb(var(--info-150) / <alpha-value>)",
          100: "rgb(var(--info-100) / <alpha-value>)",
          10: "rgb(var(--info-10) / <alpha-value>)",
          DEFAULT: "rgb(var(--info-150) / <alpha-value>)",
        },
      },
      borderRadius: {
        sm: "12px",
        md: "16px",
        lg: "18px",
        xl: "20px",
        pill: "32px",
        full: "100px",
      },
      boxShadow: {
        2: "var(--shadow-2)",
        4: "var(--shadow-4)",
        8: "var(--shadow-8)",
        12: "var(--shadow-12)",
      },
      fontSize: {
        header: ["48px", { lineHeight: "52px", fontWeight: "500" }],
        title: ["28px", { lineHeight: "32px", fontWeight: "400" }],
        subtitle: ["16px", { lineHeight: "24px", fontWeight: "600" }],
        body: ["16px", { lineHeight: "24px", fontWeight: "400" }],
        caption: ["12px", { lineHeight: "16px", fontWeight: "700" }],
      },
      backgroundImage: {
        "gradient-brand-h": "var(--gradient-horizontal)",
        "gradient-brand-v": "var(--gradient-vertical)",
      },
    },
  },
  plugins: [],
};

export default config;
