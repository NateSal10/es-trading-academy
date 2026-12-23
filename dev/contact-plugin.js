const ISSUES = 'https://github.com/NateSal10/es-trading-academy/issues'

/** Fill in how to reach us on the terms and privacy pages, from VITE_SUPPORT_EMAIL if there is one. */
export function contactPlugin(email) {
  const contact = email ? `email <a href="mailto:${email}">${email}</a>` : `<a href="${ISSUES}">write to us on GitHub</a>. That page is public, so leave out anything private`
  return { name: 'contact', transformIndexHtml: (html) => html.replaceAll('<!--contact-->', contact) }
}
