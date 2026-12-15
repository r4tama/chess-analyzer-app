/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: {
          950: '#0b0e14',
          900: '#111620',
          800: '#1a2232',
          700: '#253046',
        },
        classification: {
          book: '#A88865',
          brilliant: '#1BADA6',
          great: '#5C8BB0',
          best: '#96BC4B',
          excellent: '#96BC4B',
          inaccuracy: '#F7C631',
          mistake: '#E6912C',
          blunder: '#CA3431',
        },
      },
    },
  },
  plugins: [],
};
