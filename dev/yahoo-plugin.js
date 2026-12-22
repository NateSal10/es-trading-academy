import handler from '../api/yahoo.js'

/** Serve /api/yahoo from the same function Vercel runs, in both `dev` and `preview`. */
export function yahooPlugin() {
  const use = (server) => {
    server.middlewares.use((req, res, next) => (req.url.startsWith('/api/yahoo/') ? handler(req, res) : next()))
  }
  return { name: 'yahoo-proxy', configureServer: use, configurePreviewServer: use }
}
