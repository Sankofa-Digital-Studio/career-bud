module.exports = {
  content: {
    relative: true,
    files: ['../reference-portal/index.html', '../reference-portal/welkom-2026.html']
  },
  theme: {
    extend: {
      fontFamily: {
        sans: ['system-ui', 'Segoe UI', 'sans-serif'],
        serif: ['Georgia', 'serif']
      },
      colors: {
        mtbs: {
          navy: '#0B2545',
          blue: '#134074',
          gold: '#D97706',
          light: '#F8FAFC'
        }
      }
    }
  }
};
