import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * 「나랏일손」의 한글 문서 엔진(@rhwp/core)은 WASM 이 30MB 라 그대로 내려보내지 않고 gzip 으로 줄여 둔다.
 * 압축은 브라우저가 직접 푼다(src/ilson/engine.js).
 */
function hwpEngine() {
  const dir = path.dirname(createRequire(import.meta.url).resolve('@rhwp/core/package.json'))
  const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
  const name = `ilson/rhwp-${version}.wasm.gz`
  let packed
  const pack = () => (packed ??= gzipSync(fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')), { level: 9 }))
  return {
    name: 'hwp-engine',
    enforce: 'pre',
    config: () => ({ define: { __HWP_ENGINE_URL__: JSON.stringify(`/${name}`) }, optimizeDeps: { exclude: ['@rhwp/core'] } }),
    configureServer(server) {
      server.middlewares.use(`/${name}`, (_req, res) => res.setHeader('Content-Length', pack().length).end(pack()))
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: name, source: pack() })
    },
    transform(code, id) {
      // 압축 안 한 WASM 이 빌드 결과에 함께 들어가지 않게 한다.
      if (id.includes('@rhwp/core/rhwp.js')) return { code: code.replace("new URL('rhwp_bg.wasm', import.meta.url)", 'undefined'), map: null }
      // 문서 엔진이 찾는 글꼴 이름에 맞춘다.
      if (id.includes('noto-sans-kr/index.css')) return { code: code.replaceAll('Noto Sans KR Variable', 'Noto Sans KR'), map: null }
      return undefined
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), hwpEngine()],
})
