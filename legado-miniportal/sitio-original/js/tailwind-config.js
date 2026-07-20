/* js/tailwind-config.js */
tailwind.config = {
    theme: {
        extend: {
            colors: {
                brand: {
                    50: '#eff6ff',
                    100: '#dbeafe',
                    200: '#bfdbfe',
                    300: '#93c5fd',
                    400: '#60a5fa',
                    500: '#3b82f6',
                    600: '#2563eb', // Primary button
                    700: '#1d4ed8',
                    800: '#1e40af',
                    900: '#1e3a8a', // Deep navy
                },
                accent: {
                    50: '#ecfdf5',
                    100: '#d1fae5',
                    500: '#10b981', // Success/Active
                    600: '#059669',
                    700: '#047857',
                }
            },
            fontFamily: {
                sans: ['Inter', 'Outfit', 'sans-serif'],
            },
            animation: {
                'fade-in-up': 'fadeInUp 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards',
                'spin-slow': 'spin 3s linear infinite',
                'pulse-soft': 'pulseSoft 2.5s cubic-bezier(0.4, 0, 0.6, 1) infinite',
            },
            keyframes: {
                fadeInUp: {
                    '0%': { opacity: '0', transform: 'translateY(24px)' },
                    '100%': { opacity: '1', transform: 'translateY(0)' },
                },
                pulseSoft: {
                    '0%, 100%': { opacity: '1' },
                    '50%': { opacity: '.7' },
                }
            },
            boxShadow: {
                'app': '0 4px 20px -2px rgba(0, 0, 0, 0.05)',
                'app-hover': '0 8px 30px -4px rgba(37, 99, 235, 0.1)',
                'app-inner': 'inset 0 2px 4px 0 rgba(0, 0, 0, 0.02)',
            }
        }
    }
}
