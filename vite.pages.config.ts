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

export default defineConfig({
  // Relative URLs keep the build working under /<repo>/ on GitHub Pages.
  base: './',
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
