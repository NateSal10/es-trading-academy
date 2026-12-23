import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { contactPlugin } from './dev/contact-plugin.js'
import { headersPlugin } from './dev/headers-plugin.js'
import { yahooPlugin } from './dev/yahoo-plugin.js'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd())
  return {
    plugins: [react(), yahooPlugin(), headersPlugin(env.VITE_SUPABASE_URL), contactPlugin(env.VITE_SUPPORT_EMAIL)],
    build: {
      assetsInlineLimit: 0, // the security headers only allow fonts that are files
      rolldownOptions: {
        input: { main: 'index.html', terms: 'terms.html', privacy: 'privacy.html', missing: '404.html' },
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
  }
})
