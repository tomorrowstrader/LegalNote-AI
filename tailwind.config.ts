import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./client/index.html", "./client/src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      borderRadius: {
        lg: ".5625rem", /* 9px */
        md: ".375rem", /* 6px */
        sm: ".1875rem", /* 3px */
      },
      colors: {
        // Brand status tones (see legalnote-brand): the default Tailwind
        // red / amber / green scales are remapped so every status chip,
        // banner and icon across the app speaks the website palette.
        red: { 50: "#FDF1EF", 100: "#FADED9", 200: "#F4BCB3", 300: "#EC9284", 400: "#E2604E", 500: "#D23A27", 600: "#C42A1C", 700: "#A31F12", 800: "#841A10", 900: "#6B1810", 950: "#3D0A05" },
        amber: { 50: "#FBF5EA", 100: "#F5E8CF", 200: "#EBD09E", 300: "#DEB46A", 400: "#CC9844", 500: "#B47F2A", 600: "#9A6A1C", 700: "#8A5A12", 800: "#6E4710", 900: "#5A3A10", 950: "#331F06" },
        yellow: { 50: "#FBF5EA", 100: "#F5E8CF", 200: "#EBD09E", 300: "#DEB46A", 400: "#CC9844", 500: "#B47F2A", 600: "#9A6A1C", 700: "#8A5A12", 800: "#6E4710", 900: "#5A3A10", 950: "#331F06" },
        orange: { 50: "#FCF2EC", 100: "#F8E0D2", 200: "#F0C0A4", 300: "#E59A72", 400: "#D7764A", 500: "#C65E31", 600: "#AE4C24", 700: "#8F3D1E", 800: "#74331C", 900: "#5F2C1A", 950: "#33140A" },
        green: { 50: "#F2F5F0", 100: "#E1E9DD", 200: "#C4D3BD", 300: "#9DB594", 400: "#86A57C", 500: "#5A7A51", 600: "#48663F", 700: "#3F5640", 800: "#334535", 900: "#2B392D", 950: "#151E16" },
        emerald: { 50: "#F2F5F0", 100: "#E1E9DD", 200: "#C4D3BD", 300: "#9DB594", 400: "#86A57C", 500: "#5A7A51", 600: "#48663F", 700: "#3F5640", 800: "#334535", 900: "#2B392D", 950: "#151E16" },
        // Flat / base colors (regular buttons)
        background: "hsl(var(--background) / <alpha-value>)",
        foreground: "hsl(var(--foreground) / <alpha-value>)",
        border: "hsl(var(--border) / <alpha-value>)",
        input: "hsl(var(--input) / <alpha-value>)",
        card: {
          DEFAULT: "hsl(var(--card) / <alpha-value>)",
          foreground: "hsl(var(--card-foreground) / <alpha-value>)",
          border: "hsl(var(--card-border) / <alpha-value>)",
        },
        popover: {
          DEFAULT: "hsl(var(--popover) / <alpha-value>)",
          foreground: "hsl(var(--popover-foreground) / <alpha-value>)",
          border: "hsl(var(--popover-border) / <alpha-value>)",
        },
        primary: {
          DEFAULT: "hsl(var(--primary) / <alpha-value>)",
          foreground: "hsl(var(--primary-foreground) / <alpha-value>)",
          border: "var(--primary-border)",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary) / <alpha-value>)",
          foreground: "hsl(var(--secondary-foreground) / <alpha-value>)",
          border: "var(--secondary-border)",
        },
        muted: {
          DEFAULT: "hsl(var(--muted) / <alpha-value>)",
          foreground: "hsl(var(--muted-foreground) / <alpha-value>)",
          border: "var(--muted-border)",
        },
        accent: {
          DEFAULT: "hsl(var(--accent) / <alpha-value>)",
          foreground: "hsl(var(--accent-foreground) / <alpha-value>)",
          border: "var(--accent-border)",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
          foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
          border: "var(--destructive-border)",
        },
        ring: "hsl(var(--ring) / <alpha-value>)",
        chart: {
          "1": "hsl(var(--chart-1) / <alpha-value>)",
          "2": "hsl(var(--chart-2) / <alpha-value>)",
          "3": "hsl(var(--chart-3) / <alpha-value>)",
          "4": "hsl(var(--chart-4) / <alpha-value>)",
          "5": "hsl(var(--chart-5) / <alpha-value>)",
        },
        sidebar: {
          ring: "hsl(var(--sidebar-ring) / <alpha-value>)",
          DEFAULT: "hsl(var(--sidebar) / <alpha-value>)",
          foreground: "hsl(var(--sidebar-foreground) / <alpha-value>)",
          border: "hsl(var(--sidebar-border) / <alpha-value>)",
        },
        "sidebar-primary": {
          DEFAULT: "hsl(var(--sidebar-primary) / <alpha-value>)",
          foreground: "hsl(var(--sidebar-primary-foreground) / <alpha-value>)",
          border: "var(--sidebar-primary-border)",
        },
        "sidebar-accent": {
          DEFAULT: "hsl(var(--sidebar-accent) / <alpha-value>)",
          foreground: "hsl(var(--sidebar-accent-foreground) / <alpha-value>)",
          border: "var(--sidebar-accent-border)"
        },
        status: {
          online: "#5A7A51",
          away: "#B47F2A",
          busy: "#C42A1C",
          offline: "rgb(156 163 175)",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)"],
        serif: ["var(--font-serif)"],
        mono: ["var(--font-mono)"],
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate"), require("@tailwindcss/typography")],
} satisfies Config;
