import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        orbit: {
          void: "#06070C",
          panel: "#101117",
          elevated: "#161821",
          hover: "#1D202C",
          text: "#F5F4FA",
          secondary: "#A6A5B8",
          muted: "#6E6D7F",
          ivory: "#FFF2D6",
          accent: "#FFCA9E",
          projects: "#FFAE72",
          development: "#94ACFF",
          ailab: "#C496FF",
          university: "#65E4CB",
          resources: "#FC92B5",
          journal: "#F3D478",
        },
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          '"SF Pro Text"',
          '"SF Pro Display"',
          "system-ui",
          '"Khmer MN"',
          '"Noto Sans Khmer"',
          "sans-serif",
        ],
        mono: [
          '"SF Mono"',
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          "monospace",
        ],
      },
    },
  },
  plugins: [],
};

export default config;
