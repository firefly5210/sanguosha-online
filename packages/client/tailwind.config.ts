import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        sgs: {
          bg: '#110f0d',
          table: '#1b1612',
          panel: '#231b15',
          'panel-deep': '#16120e',
          border: '#5c4628',
          gold: '#c8a253',
          'gold-bright': '#e6c87a',
          crimson: '#b52b27',
          jade: '#3bb273',
          amber: '#e29b2e',
          parchment: '#f3e6cc',
        },
        kingdom: {
          wei: '#3b6db3',
          shu: '#c64132',
          wu: '#2f8f5b',
          qun: '#8d7a47',
          shen: '#9b5de5',
        },
      },
      fontFamily: {
        serif: [
          '"Noto Serif SC"',
          '"Songti SC"',
          'STSong',
          '"PingFang SC"',
          '"Microsoft YaHei"',
          'serif',
        ],
        sans: ['"PingFang SC"', '"Microsoft YaHei"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        'gold-glow': '0 0 18px rgba(230, 200, 122, 0.38)',
        'gold-strong': '0 0 24px rgba(230, 200, 122, 0.65)',
        'crimson-glow': '0 0 20px rgba(181, 43, 39, 0.55)',
        'shen-glow': '0 0 20px rgba(155, 93, 229, 0.45)',
        card: '0 8px 18px rgba(0, 0, 0, 0.65)',
      },
    },
  },
  plugins: [],
};

export default config;
