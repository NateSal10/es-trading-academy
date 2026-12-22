import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { yahooPlugin } from './dev/yahoo-plugin.js'

export default defineConfig({
  plugins: [react(), yahooPlugin()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'charts', test: /node_modules[\\/](lightweight-charts|fancy-canvas)/ },
            { name: 'supabase', test: /node_modules[\\/]@supabase/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
  test: { include: ['tests/**/*.test.js'], environment: 'node' },
})
