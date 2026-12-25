/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        forest: { 50:'#edf7ef',100:'#d9efdf',600:'#39895a',700:'#2d7649',800:'#235337',900:'#17432e' },
        electric: { 400:'#9aebb4',500:'#7adf9d',600:'#59c77c' },
        ink: '#0f172a',
      },
      fontFamily: { sans: ['Inter','system-ui','sans-serif'] },
    },
  },
  plugins: [],
};
