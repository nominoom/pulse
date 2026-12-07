import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      keyframes: {
        "subtle-pulse": {
          "0%, 100%": { transform: "scale(1)" },
          "20%": { transform: "scale(1.12)" },
          "38%": { transform: "scale(0.99)" },
          "54%": { transform: "scale(1.06)" },
        },
      },
      animation: {
        "subtle-pulse": "subtle-pulse 1.25s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
