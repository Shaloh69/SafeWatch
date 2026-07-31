/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // SafeWatch design tokens (SAFEWATCH_DESIGN_AND_HOSTING.md §1, confirmed
      // with the user before wiring through components): near-black dark-mode
      // canvas, safety-orange as the single accent, teal-gray for secondary/
      // muted surfaces. Same tokens in both apps -- "two dashboards, two
      // moods, same design system."
      colors: {
        canvas: {
          DEFAULT: '#0a0a0c', // page background
          raised: '#141417',  // cards, panels
          overlay: '#1c1c20', // modals, popovers, dropdowns
          border: '#2a2a2f',
        },
        foreground: {
          DEFAULT: '#f2f2f3',
          muted: '#9a9aa2',
        },
        accent: {
          50: '#fff4ed',
          100: '#ffe4d1',
          200: '#ffc59f',
          300: '#ff9d5c',
          400: '#ff7a2e',
          500: '#f9640f', // base safety-orange
          600: '#e04f04',
          700: '#b93c02',
          800: '#943008',
          900: '#78290b',
        },
        secondary: {
          50: '#f4f7f7',
          100: '#e3eaea',
          200: '#c7d5d6',
          300: '#a1b7b9',
          400: '#748e91',
          500: '#597276',
          600: '#475c60',
          700: '#3b4c4f',
          800: '#2f3c3f',
          900: '#252f31',
        },
        // Compliance status colors -- deliberately never reused for the
        // accent, so a flagged violation still stands out on its own
        // (SAFEWATCH_DESIGN_AND_HOSTING.md §1). `unknown` covers fix 2.6's
        // PPE_STATUS=UNKNOWN (couldn't determine), distinct from both.
        compliant: { DEFAULT: '#3ba55d', bg: '#173323' },
        noncompliant: { DEFAULT: '#e05252', bg: '#3a1c1c' },
        unknown: { DEFAULT: '#c9a13b', bg: '#332a14' },
      },
    },
  },
  plugins: [],
};
