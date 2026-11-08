/** @type {import('tailwindcss').Config} */

// Wraps a CSS variable (an "R G B" triplet, defined in globals.css) so
// Tailwind's opacity modifiers (bg-accent/15, text-violation/60, ...) work
// correctly -- this is Tailwind's own documented pattern for CSS-variable
// -backed colors that still need alpha support, not a workaround.
const withAlpha = (cssVar) => `rgb(var(${cssVar}) / <alpha-value>)`;

module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  // No `darkMode` config -- dark/light is handled entirely by the CSS
  // variables in globals.css ([data-theme="light"] override), not
  // Tailwind's own `dark:` variant system, so there's nothing to set here.
  theme: {
    extend: {
      // DESIGN.md is the enforced source of truth for every value here --
      // this file only wires token NAMES to the CSS variables in
      // globals.css (which hold the actual dark/light values); no literal
      // color ever belongs in this file or in a component.
      fontFamily: {
        sans: ['var(--font-outfit)', 'ui-sans-serif', 'sans-serif'],
        // Figma's login frame is set in Poppins; the app shell in Outfit.
        poppins: ['var(--font-poppins)', 'ui-sans-serif', 'sans-serif'],
        mono: ['var(--font-geist-mono)', 'ui-monospace', 'monospace'],
      },
      colors: {
        canvas: withAlpha('--bg-canvas-rgb'),
        surface: withAlpha('--bg-surface-rgb'),
        'surface-raised': withAlpha('--bg-surface-raised-rgb'),
        border: withAlpha('--border-rgb'),
        foreground: {
          DEFAULT: withAlpha('--text-primary-rgb'),
          muted: withAlpha('--text-muted-rgb'),
        },
        accent: {
          DEFAULT: withAlpha('--accent-rgb'),
          hover: withAlpha('--accent-hover-rgb'),
        },
        // Shared status colors -- identical token values in both apps'
        // configs, on purpose (DESIGN.md: never varies by app).
        compliant: withAlpha('--status-compliant-rgb'),
        idle: withAlpha('--status-idle-rgb'),
        'on-accent': withAlpha('--on-accent-rgb'),
        'nav-active': { DEFAULT: withAlpha('--nav-active-rgb'), fg: withAlpha('--on-nav-active-rgb') },
        'card-light': { DEFAULT: withAlpha('--card-light-rgb'), fg: withAlpha('--on-card-light-rgb') },
        field: withAlpha('--field-rgb'),
        link: withAlpha('--link-rgb'),
        violation: withAlpha('--status-violation-rgb'),
        pending: withAlpha('--status-pending-rgb'),
      },
      borderRadius: {
        // Figma radii, identical in both apps: inputs/buttons 4px, rows 10px,
        // panels 12px, login card / large panels 16px.
        DEFAULT: '4px',
        sm: '2px',
        md: '6px',
        lg: '10px',
        xl: '12px',
        '2xl': '16px',
      },
      // DESIGN.md: "A subtle shimmer sweep (gradient animation
      // left-to-right)... If you can't tell it's animated from a still
      // screenshot, it's wrong." Not Tailwind's built-in animate-pulse
      // (opacity fade) -- see components/Skeleton.tsx for the gradient
      // this animates the position of.
      keyframes: {
        shimmer: {
          '0%':   { backgroundPosition: '-150% 0' },
          '100%': { backgroundPosition: '150% 0' },
        },
      },
      animation: {
        shimmer: 'shimmer 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
