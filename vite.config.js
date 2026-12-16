import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Относительные пути к ассетам: сайт работает и в корне домена, и в подпапке GitHub Pages.
  base: './',
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
})
