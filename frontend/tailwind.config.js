/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bubble: {
          self: '#2563eb',
          'self-text': '#ffffff',
          human: '#f3f4f6',
          'human-text': '#111827',
          'platform-agent': '#7c3aed',
          'platform-agent-text': '#ffffff',
          'user-agent': '#059669',
          'user-agent-text': '#ffffff',
          moderator: '#d97706',
          'moderator-text': '#ffffff',
        },
      },
    },
  },
  plugins: [],
}

