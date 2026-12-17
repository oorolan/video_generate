import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        vf: {
          canvas: "var(--bg-canvas)",
          panel: "var(--bg-panel)",
          elevated: "var(--bg-elevated)",
          inset: "var(--bg-inset)",
          accent: "var(--accent-primary)",
          tally: "var(--accent-primary)",
          youtube: "var(--accent-youtube)",
          live: "var(--status-live)",
          ready: "var(--status-ready)",
          danger: "var(--status-danger)",
        },
      },
      fontFamily: {
        display: ["var(--font-display)", "system-ui", "sans-serif"],
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
