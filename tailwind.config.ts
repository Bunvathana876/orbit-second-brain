import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/context/**/*.{ts,tsx}",
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        orbit: {
          void: "#03060B",
          panel: "#0D1727",
          elevated: "#122035",
          hover: "#182A45",
          border: "#26364B",
          text: "#EDF3FC",
          secondary: "#A7B6C9",
          muted: "#6F839D",
          ivory: "#FFF3DC",
          accent: "#FFC579",
          nav: "#58A6FF",
          projects: "#FFAE72",
          development: "#8FB3FF",
          ailab: "#C29EFF",
          university: "#68E0C8",
          resources: "#F595B4",
          journal: "#F3D37A",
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
