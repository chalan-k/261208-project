import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

// 여러 페이지 앱: 루트의 HTML 파일마다 하나씩 빌드
const pages = ['index', 'student', 'gallery', 'records', 'teacher', 'print-cards']

export default defineConfig({
  build: {
    rolldownOptions: {
      input: Object.fromEntries(
        pages.map((name) => [name, fileURLToPath(new URL(`./${name}.html`, import.meta.url))]),
      ),
    },
  },
})
