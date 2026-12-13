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
          elevated: "#1D2436",
          border: "rgba(255, 255, 255, 0.08)",
          accent: "#38BDF8",
          indigo: "#6366F1",
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "Segoe UI Variable",
          "Segoe UI",
          "system-ui",
          "-apple-system",
          "sans-serif",
        ],
      },
    },
  },
  plugins: [],
};
