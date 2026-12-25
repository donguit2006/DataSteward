import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 18081,
    strictPort: true,
    // Khi phát triển, Vite chuyển /api sang FastAPI nên không cần cấu hình CORS
    proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:18000' },
  },
  // Gói 3D (three.js) nặng khoảng 700 KB trước khi nén, nhưng chỉ trang đầu tải nó.
  build: { chunkSizeWarningLimit: 800 },
  test: { environment: 'jsdom' },
})
