import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
      colors: {
        bg: {
          primary: "var(--bg-primary)",
          secondary: "var(--bg-secondary)",
          glass: "var(--bg-glass)",
          solid: "var(--bg-solid)",
        },
        accent: {
          DEFAULT: "var(--accent)",
          secondary: "var(--accent-secondary)",
        },
        semantic: {
          positive: "var(--positive)",
          warning: "var(--warning)",
          danger: "var(--danger)",
        },
        ink: {
          primary: "var(--text-primary)",
          muted: "var(--text-muted)",
          faint: "var(--text-faint)",
        },
      },
      borderRadius: {
        panel: "16px",
        control: "10px",
        chip: "999px",
      },
    },
  },
  plugins: [],
} satisfies Config;
