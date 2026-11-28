import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#FCFBFE',
        sidebar: '#F7F5FB',
        surface: '#FFFFFF',
        composer: '#F4F1FA',
        active: '#EDE8FA',
        hover: '#F1EDF9',
        border: '#ECE8F4',
        primary: { DEFAULT: '#7C5CBF', strong: '#6B4BAE' },
        send: { DEFAULT: '#A68BEA', disabled: '#D9CEF5' },
        text: '#2A2540',
        // slightly darkened vs spec (#8A859A) to reach 4.5:1 on tinted backgrounds
        muted: '#757086',
        danger: '#D9475B',
        success: '#3E9B6A',
        'on-primary': '#FFFFFF',
      },
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      boxShadow: { soft: '0 1px 2px rgba(60,40,120,0.06)' },
      keyframes: {
        blink: { '50%': { opacity: '0' } },
        dot: { '0%,80%,100%': { opacity: '0.25' }, '40%': { opacity: '1' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-in': { from: { transform: 'translateX(100%)' }, to: { transform: 'translateX(0)' } },
        'pop-in': {
          from: { opacity: '0', transform: 'scale(0.97)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
      },
      animation: {
        blink: 'blink 1s steps(2) infinite',
        dot: 'dot 1.2s ease-in-out infinite',
        shimmer: 'shimmer 1.6s infinite',
        'fade-in': 'fade-in 150ms ease-out',
        'pop-in': 'pop-in 150ms ease-out',
        'slide-in': 'slide-in 200ms ease-out',
      },
    },
  },
  plugins: [],
} satisfies Config
