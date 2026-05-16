import { jsxRenderer } from 'hono/jsx-renderer'

export const renderer = jsxRenderer(({ children }) => {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>LearnHub — Smart Learning + Jarvis AI</title>
        <meta name="description" content="LearnHub is a learning + community + AI platform powered by Jarvis." />
        <script src="https://cdn.tailwindcss.com"></script>
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/css/all.min.css" />
        <link rel="stylesheet" href="/static/style.css" />
      </head>
      <body class="bg-slate-950 text-slate-100">
        {children}
        <script src="/static/app.js" defer></script>
      </body>
    </html>
  )
})
