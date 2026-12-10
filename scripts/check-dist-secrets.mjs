// 배포 전 점검: 브라우저로 가는 빌드 결과(dist)에 서버 비밀 값이 들어가지 않았는지 찾기 (값은 출력하지 않음)
// 사용법: npm run build 다음에 node scripts/check-dist-secrets.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
const env = {}
for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) env[m[1]] = m[2].replace(/^"|"$/g, '') }
const files = []
const walk = (d) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p) })
walk('dist')
const all = files.map((f) => [f, readFileSync(f, 'latin1')])
const keyBody = (env.FIREBASE_PRIVATE_KEY || '').replace(/-----[^-]+-----|\n|\s/g, '')
const checks = {
  'OPENAI_API_KEY 값': env.OPENAI_API_KEY || null,
  'OPENAI 변수 이름': 'OPENAI_',
  'sk- 로 시작하는 키 모양': /sk-[A-Za-z0-9_-]{20,}/,
  'FIREBASE_PRIVATE_KEY 값(본문 일부)': keyBody ? keyBody.slice(40, 100) : null,
  'BEGIN PRIVATE KEY': 'BEGIN PRIVATE KEY',
  'FIREBASE_PRIVATE_KEY 변수 이름': 'FIREBASE_PRIVATE_KEY',
  'FIREBASE_CLIENT_EMAIL 값': env.FIREBASE_CLIENT_EMAIL || null,
  'TEACHER_INVITE_CODE 값': env.TEACHER_INVITE_CODE || null,
  'TEACHER_INVITE_CODE 변수 이름': 'TEACHER_INVITE_CODE',
  'service-account 파일 내용(private_key_id)': 'private_key_id',
}
let found = 0
for (const [label, needle] of Object.entries(checks)) {
  if (!needle) { console.log(`건너뜀  ${label} (값이 비어 있음)`); continue }
  const hits = all.filter(([, text]) => (needle instanceof RegExp ? needle.test(text) : text.includes(needle))).map(([f]) => f)
  found += hits.length
  console.log(`${hits.length ? '발견!' : '없음  '}  ${label}${hits.length ? ' → ' + hits.join(', ') : ''}`)
}
console.log(`\ndist 파일 ${files.length}개 검사 · ${found ? '⚠ 비밀 값 발견' : '비밀 값 없음'}`)
console.log('브라우저용 공개 값(VITE_FIREBASE_API_KEY)은 들어가는 게 정상:', all.some(([, t]) => t.includes(env.VITE_FIREBASE_API_KEY)) ? '들어 있음' : '없음')
console.log('dist 안의 서버 코드(netlify/, .mjs):', files.filter((f) => /netlify|\.mjs$/.test(f)).length + '개')
process.exitCode = found ? 1 : 0
