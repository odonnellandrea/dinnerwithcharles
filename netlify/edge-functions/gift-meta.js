// dinnerwithcharles.com/gift: swap the page's title, description and link-preview tags so an ad or a
// shared link shows the gift headline and photo instead of the home page's. Everything else about
// the page is unchanged; the app itself still renders in the browser.
const TITLE = 'Gift a Package of Chef-Cooked Dinners in Manhattan | Dinner with Charles'
const DESCRIPTION = 'Give 1, 2, 3 or 4 weeks of chef-cooked dinners, delivered every Monday anywhere in Manhattan. For new parents, busy seasons, or just because.'
const OG_TITLE = 'Give them one less thing to worry about.'
const OG_DESCRIPTION = 'A gift of chef-cooked dinners: three entrées and two sides each week, delivered Monday anywhere in Manhattan.'

export default async (request, context) => {
  const response = await context.next()
  const type = response.headers.get('content-type') || ''
  if (!type.includes('text/html')) return response
  const origin = new URL(request.url).origin
  const image = `${origin}/gift-preview.jpg`
  let html = await response.text()
  const set = (pattern, replacement) => { html = html.replace(pattern, replacement) }
  set(/<title>[^<]*<\/title>/, `<title>${TITLE}</title>`)
  set(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${DESCRIPTION}" />`)
  set(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${OG_TITLE}" />`)
  set(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${OG_DESCRIPTION}" />`)
  set(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${origin}/gift" />`)
  set(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${image}" />`)
  set(/<meta property="og:image:alt" content="[^"]*" \/>/, `<meta property="og:image:alt" content="Sliced roast chicken with potatoes on a burgundy plate, a gift from Dinner with Charles" />`)
  set(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${OG_TITLE}" />`)
  set(/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${OG_DESCRIPTION}" />`)
  set(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${image}" />`)
  html = html.replace('</head>', `<link rel="canonical" href="${origin}/gift" />\n  </head>`)
  return new Response(html, { status: response.status, headers: response.headers })
}

export const config = { path: ['/gift', '/gift/'] }
