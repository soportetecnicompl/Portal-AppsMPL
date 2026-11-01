import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'node:path'

export default defineConfig({
  plugins: [react()],
  test: {
    // `node` sigue siendo el entorno por defecto: los tests de `lib/` son puros
    // y así no pagan el costo de montar un DOM. Los de componentes declaran
    // `jsdom` por archivo con `// @vitest-environment jsdom`.
    environment: 'node',
    include: ['lib/**/*.test.ts', 'components/**/*.test.tsx', 'app/**/*.test.ts', 'scripts/**/*.test.ts'],
    setupFiles: ['test/setup-dom.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
      'server-only': path.resolve(__dirname, 'test/server-only-stub.ts'),
    },
  },
})
