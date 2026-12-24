/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#060A14',
        stadium: '#0C1222',
        kpfsBlue: '#3851A1',
        kpfsCobalt: '#3952A2',
        kpfsCyan: '#0DC0E8',
        kpfsGreen: '#58B646',
        kpfsMint: '#04D99D',
        kpfsGold: '#C69E63',
        gold: '#0DC0E8',
        sold: '#04D99D',
        unsold: '#EF4444',
      },
      fontFamily: {
        geo: ['"Geologica"', '"Plus Jakarta Sans"', 'sans-serif'],
        display: ['"Barlow Condensed"', '"Geologica"', 'sans-serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      boxShadow: {
        glowGold: '0 0 28px -6px rgba(13, 192, 232, 0.45)',
        glowKpfs: '0 8px 30px -8px rgba(56, 81, 161, 0.55), 0 0 22px -6px rgba(13, 192, 232, 0.35)',
        glowSold: '0 0 34px -6px rgba(4, 217, 157, 0.48)',
        glowUnsold: '0 0 34px -6px rgba(239, 68, 68, 0.45)',
        saas: '0 1px 0 0 rgba(255,255,255,0.06) inset, 0 18px 40px -20px rgba(2, 6, 23, 0.85)',
      },
    },
  },
  plugins: [],
};
