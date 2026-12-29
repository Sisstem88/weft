/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)'],
        display: ['var(--font-display)'],
        mono: ['var(--font-mono)'],
      },
      colors: {
        canvas: 'var(--bg-canvas)',
        surface: 'var(--bg-surface)',
        elev: 'var(--bg-elev)',
        hover: 'var(--bg-hover)',
        ink: 'var(--ink-primary)',
        'ink-secondary': 'var(--ink-secondary)',
        'ink-muted': 'var(--ink-muted)',
        hairline: 'var(--border-hairline)',
        'hairline-strong': 'var(--border-strong)',
        accent: 'var(--accent-primary)',
        'accent-secondary': 'var(--accent-secondary)',
        positive: 'var(--tone-positive)',
        warning: 'var(--tone-warning)',
        danger: 'var(--tone-danger)',
      },
    },
  },
  plugins: [],
};
