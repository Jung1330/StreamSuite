/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: {
          950: "#090b10",
          900: "#0f131b",
          850: "#141925",
          800: "#1a2030",
          700: "#242c40",
        },
        accent: {
          500: "#f43f5e",
          400: "#fb7185",
          600: "#e11d48",
        },
      },
      fontFamily: {
        sans: ['"Inter"', '"Segoe UI"', "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
