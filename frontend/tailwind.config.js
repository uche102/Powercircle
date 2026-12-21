/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        forest: { 50:'#f0fdf4',100:'#dcfce7',600:'#166534',700:'#14532d',800:'#052e16',900:'#022c22' },
        electric: { 400:'#4ade80',500:'#22c55e',600:'#16a34a' },
        ink: '#0f172a',
      },
      fontFamily: { sans: ['Inter','system-ui','sans-serif'] },
    },
  },
  plugins: [],
};
