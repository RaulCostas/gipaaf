import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const buildVersion = String(Date.now())

const versionManifestPlugin = () => ({
  name: 'version-manifest-plugin',
  generateBundle(this: any) {
    this.emitFile({
      type: 'asset',
      fileName: 'version.json',
      source: JSON.stringify({ version: buildVersion }),
    })
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), versionManifestPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(buildVersion),
  },
  server: {
    port: 5174,
  },
})
