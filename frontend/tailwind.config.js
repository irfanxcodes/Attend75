/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eff6ff',
          500: '#0ea5e9',
          700: '#0369a1',
        },
      },
      keyframes: {
        hourglass: {
          '0%, 100%': { transform: 'rotate(0deg)' },
          '50%': { transform: 'rotate(180deg)' },
        },
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        // One short horizontal shake for a field with an error
        shake: {
          '0%, 100%': { transform: 'translateX(0)' },
          '20%': { transform: 'translateX(-6px)' },
          '40%': { transform: 'translateX(5px)' },
          '60%': { transform: 'translateX(-4px)' },
          '80%': { transform: 'translateX(2px)' },
        },
        // Slow drift for background glows
        drift: {
          '0%': { transform: 'translate(0, 0) scale(1)' },
          '100%': { transform: 'translate(14px, 10px) scale(1.08)' },
        },
        // Gentle up-and-down idle motion
        bob: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-4px)' },
        },
        // Arcade card scene: pipes and ground scroll past, mascot flaps
        arcadeScroll: {
          '0%': { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(-50%)' },
        },
        arcadeFlap: {
          '0%, 100%': { transform: 'translateY(2px) rotate(8deg)' },
          '30%': { transform: 'translateY(-9px) rotate(-16deg)' },
          '60%': { transform: 'translateY(-2px) rotate(-4deg)' },
        },
        // Arcade "PRESS START" blink
        blink: {
          '0%, 49%': { opacity: '1' },
          '50%, 100%': { opacity: '0' },
        },
        // Jewel Box: banner photos float at their own tilt (--r), sparkles twinkle,
        // scrapbook polaroids wiggle when pressed
        fanFloat: {
          '0%, 100%': { transform: 'translateY(0) rotate(var(--r, 0deg))' },
          '50%': { transform: 'translateY(-5px) rotate(var(--r, 0deg))' },
        },
        twinkle: {
          '0%, 100%': { opacity: '0.3', transform: 'scale(0.8)' },
          '50%': { opacity: '1', transform: 'scale(1.15)' },
        },
        wiggle: {
          '0%, 100%': { transform: 'rotate(0deg) scale(1.03)' },
          '25%': { transform: 'rotate(2deg) scale(1.03)' },
          '75%': { transform: 'rotate(-2deg) scale(1.03)' },
        },
        // Light sweep across skeleton placeholders
        shimmer: {
          '0%': { backgroundPosition: '100% 0' },
          '100%': { backgroundPosition: '0% 0' },
        },
      },
      animation: {
        hourglass: 'hourglass 1.5s ease-in-out infinite',
        fadeIn: 'fadeIn 0.25s ease-out both',
        'fade-in': 'fadeIn 0.3s ease-out both',
        'slide-up': 'slideUp 0.3s ease-out both',
        shake: 'shake 0.36s ease-in-out',
        shimmer: 'shimmer 1.5s ease-in-out infinite',
        drift: 'drift 9s ease-in-out infinite alternate',
        'arcade-scroll': 'arcadeScroll 8s linear infinite',
        'arcade-flap': 'arcadeFlap 1.3s ease-in-out infinite',
        bob: 'bob 2s ease-in-out infinite',
        blink: 'blink 1.1s steps(1, end) infinite',
        'fan-float': 'fanFloat 3.2s ease-in-out infinite',
        twinkle: 'twinkle 2s ease-in-out infinite',
        wiggle: 'wiggle 0.45s ease-in-out',
      },
    },
  },
  plugins: [],
}

