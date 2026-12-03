import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./sidepanel.html", "./src/sidepanel/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "var(--bg)",
        surface: "var(--surface)",
        "surface-interactive": "var(--surface-interactive)",
        "surface-hover": "var(--surface-hover)",
        "border-subtle": "var(--border-subtle)",
        text: "var(--text)",
        "text-muted": "var(--text-muted)",
        "border-strong": "var(--border-strong)",
        accent: "var(--accent)",
        "on-accent": "var(--on-accent)",
        danger: "var(--danger)",
        "danger-bg": "var(--danger-bg)",
        success: "var(--success)",
        "success-bg": "var(--success-bg)",
        warn: "var(--warn)",
        "warn-bg": "var(--warn-bg)",
        "redact-fill": "var(--redact-fill)",
        "redact-text": "var(--redact-text)",
      },
      fontFamily: {
        sans: ['"Inter"', "system-ui", "-apple-system", '"Segoe UI"', "Roboto", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", '"SF Mono"', "Menlo", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
