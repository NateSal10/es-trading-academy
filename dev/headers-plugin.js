import { readFileSync } from 'node:fs'

/**
 * Send the security headers from vercel.json with `vite preview` too, so anything they block fails in
 * the browser tests and not in front of people. Only what assumes https is left out.
 */
export function headersPlugin(supabaseUrl) {
  return {
    name: 'vercel-headers',
    configurePreviewServer(server) {
      const { headers } = JSON.parse(readFileSync('vercel.json', 'utf8')).headers.find((h) => h.source === '/(.*)')
      server.middlewares.use((req, res, next) => {
        for (const { key, value } of headers) {
          if (key === 'Strict-Transport-Security') continue
          res.setHeader(key, value.replace(/https:\/\/\w+\.supabase\.co/, supabaseUrl || '$&').replace('; upgrade-insecure-requests', ''))
        }
        next()
      })
    },
  }
}
