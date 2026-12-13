/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        stream: {
          bg: "#090B10",
          surface: "#111520",
          card: "#161B29",
          elevated: "#1C2335",
          border: "#252E42",
          accent: "#3B82F6",
          accentHover: "#2563EB",
          cyan: "#06B6D4",
          danger: "#EF4444",
          warning: "#F59E0B",
          success: "#10B981",
        },
      },
      fontFamily: {
        sans: ['"Segoe UI Variable"', '"Segoe UI"', "Inter", "system-ui", "sans-serif"],
        mono: ['"Cascadia Code"', '"JetBrains Mono"', "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};
