// 작품 설명 코드 검사 (AI 없이): 답의 문장 수, 금지 표현, 질문 되풀이, [[ ]]와 낱말 풀이(terms)가 맞는지, 질문 3개 이상
//   node scripts/check-descriptions.mjs            ← public/presets/descriptions.json 전체
//   node scripts/check-descriptions.mjs tb-108     ← 이 작품만 (쉼표로 여러 개)
// 기준은 scripts/lib/description-rules.mjs (build-descriptions.mjs와 같은 것)
import { readFileSync } from 'node:fs'
import { checkDescription } from './lib/description-rules.mjs'

const all = JSON.parse(readFileSync('public/presets/descriptions.json', 'utf8'))
const only = process.argv[2] ? new Set(process.argv[2].split(',')) : null
let bad = 0
let total = 0
for (const [id, d] of Object.entries(all)) {
  if (only && !only.has(id)) continue
  total++
  const problems = checkDescription(d)
  if (!problems.length) continue
  bad++
  console.log(`\n${id}: 문제 ${problems.length}개`)
  for (const p of problems) console.log(`  - ${p.where} (기준 ${p.rule}) ${p.reason}`)
}
console.log(`\n${total}점 중 통과 ${total - bad}점, 문제 있음 ${bad}점`)
process.exit(bad ? 1 : 0)
