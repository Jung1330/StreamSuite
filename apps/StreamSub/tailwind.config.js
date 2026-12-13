/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./overlay.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        stream: {
          bg: "#090d16",
          panel: "#111827",
          card: "#151e30",
          border: "#23304a",
          accent: "#38bdf8",
          accent2: "#818cf8",
        },
      },
    },
  },
  plugins: [],
};
