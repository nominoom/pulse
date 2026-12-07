import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./hooks/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        pulse: {
          bg: "#090b10",
          surface: "#11151f",
          elevated: "#171c29",
          border: "#22293a",
          accent: "#f43f5e",
          emerald: "#10b981",
          amber: "#f59e0b",
          sky: "#38bdf8",
        },
      },
      animation: {
        heartbeat: "heartbeat 1.2s ease-in-out infinite",
      },
      keyframes: {
        heartbeat: {
          "0%, 100%": { transform: "scale(1)" },
          "18%": { transform: "scale(1.16)" },
          "34%": { transform: "scale(0.98)" },
          "50%": { transform: "scale(1.08)" },
        },
      },
    },
  },
  plugins: [],
};

export default config;
