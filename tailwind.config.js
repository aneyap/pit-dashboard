/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        pit: {
          black: '#0b111a',
          panel: '#101925',
          line: '#243041',
          cyan: '#00BAFF',
          aqua: '#33BECC',
          blue: '#1179EE',
        },
      },
      fontFamily: {
        headline: ['"Chalet Comprime Eighty"', 'Impact', 'sans-serif'],
        subhead: ['"SF Pro Display Light"', '"SF Pro Display"', 'sans-serif'],
        body: ['"SF Pro Display Medium"', '"SF Pro Display"', 'sans-serif'],
      },
      boxShadow: {
        cyan: '0 0 24px rgba(0, 186, 255, .16)',
      },
    },
  },
  plugins: [],
};
