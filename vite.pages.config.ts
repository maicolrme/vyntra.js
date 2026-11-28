import { defineConfig } from 'vite'
import { resolve } from 'path'
import { readdirSync } from 'fs'

// Build every example and test page as a static HTML entry so the demo site
// can be deployed to GitHub Pages without a Node.js server.
const htmlEntries = (dir: string) =>
  Object.fromEntries(
    readdirSync(resolve(__dirname, dir))
      .filter((file) => file.endsWith('.html'))
      .map((file) => [
        `${dir}/${file.replace(/\.html$/, '')}`,
        resolve(__dirname, dir, file)
      ])
  )

const repo = process.env.GITHUB_REPOSITORY?.split('/')[1]

// Project pages are served from /<repo>/, so assets need that prefix in the
// generated HTML. Local builds (and user pages) keep the root base.
const base =
  process.env.PAGES_BASE ||
  (!repo || repo.endsWith('.github.io') ? '/' : `/${repo}/`)

export default defineConfig({
  base,
  build: {
    outDir: 'site',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        ...htmlEntries('examples'),
        ...htmlEntries('tests')
      }
    }
  }
})
