import type { Config } from "tailwindcss";

// Wrap a raw-OKLCH CSS var so Tailwind can still apply opacity modifiers.
const oklchVar = (name: string) => `oklch(var(${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: "media",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        border: oklchVar("--border"),
        input: oklchVar("--input"),
        ring: oklchVar("--ring"),
        background: oklchVar("--background"),
        foreground: oklchVar("--foreground"),
        primary: {
          DEFAULT: oklchVar("--primary"),
          foreground: oklchVar("--primary-foreground"),
        },
        secondary: {
          DEFAULT: oklchVar("--secondary"),
          foreground: oklchVar("--secondary-foreground"),
        },
        destructive: {
          DEFAULT: oklchVar("--destructive"),
          foreground: oklchVar("--destructive-foreground"),
        },
        muted: {
          DEFAULT: oklchVar("--muted"),
          foreground: oklchVar("--muted-foreground"),
        },
        accent: {
          DEFAULT: oklchVar("--accent"),
          foreground: oklchVar("--accent-foreground"),
        },
        popover: {
          DEFAULT: oklchVar("--popover"),
          foreground: oklchVar("--popover-foreground"),
        },
        card: {
          DEFAULT: oklchVar("--card"),
          foreground: oklchVar("--card-foreground"),
        },
        sell: {
          DEFAULT: oklchVar("--sell"),
          soft: oklchVar("--sell-soft"),
          ink: oklchVar("--sell-ink"),
        },
        buy: {
          DEFAULT: oklchVar("--buy"),
          soft: oklchVar("--buy-soft"),
          ink: oklchVar("--buy-ink"),
        },
        positive: {
          DEFAULT: oklchVar("--positive"),
          soft: oklchVar("--positive-soft"),
        },
        warning: {
          DEFAULT: oklchVar("--warning"),
          soft: oklchVar("--warning-soft"),
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
      borderRadius: {
        xl: "calc(var(--radius) + 6px)",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 3px)",
        sm: "calc(var(--radius) - 6px)",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
