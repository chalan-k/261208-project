// 새 기본 작품 설명을 이미 저장된 작품(Firestore artworks)에 반영 (내 컴퓨터에서 한 번 실행)
//   node scripts/sync-descriptions.mjs --dry-run   ← 몇 개가 바뀌는지 보기만 (쓰지 않음)
//   node scripts/sync-descriptions.mjs             ← 실제로 바꿈
// - presetId가 있는 작품만 (교과서 명화)
// - 작품 설명: description.origin이 "teacher"(선생님이 고친 것)면 절대 덮어쓰지 않음. "default"이거나 설명이 없을 때만 새 설명으로
// - 보이는 것 메모(aiContext, 루미가 봄): 비어 있거나 예전 기본값(aiContextDefault)과 같을 때만(= 선생님이 고치지 않았을 때) 새 값으로
// 입력: public/presets/descriptions.json, public/presets/aicontext.json (scripts/build-descriptions.mjs가 만듦)
// 관리자 권한: .env.local의 서비스 계정 값(FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY) — 키 파일·값은 커밋하지 않음
import { readFileSync, existsSync } from 'node:fs'

for (const file of ['.env', '.env.local']) {
  if (!existsSync(file)) continue
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/)
    if (m && !process.env[m[1]] && m[2].trim()) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '')
  }
}
const dryRun = process.argv.includes('--dry-run')
const { db, FieldValue } = await import('../netlify/lib/admin.mjs')
const { normalizeDescription } = await import('../src/lib/description.js')

const descriptions = JSON.parse(readFileSync('public/presets/descriptions.json', 'utf8'))
const aiContexts = existsSync('public/presets/aicontext.json') ? JSON.parse(readFileSync('public/presets/aicontext.json', 'utf8')) : {}

const snap = await db.collection('artworks').where('presetId', '>=', 'tb-').where('presetId', '<', 'tb.').get()
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const stats = { total: snap.size, desc: 0, keepTeacher: 0, noNew: 0, sameDesc: 0, ai: 0, keepAi: 0 }
const writes = []
for (const doc of snap.docs) {
  const a = doc.data()
  const id = a.presetId
  const patch = {}
  // 작품 설명
  const fresh = descriptions[id] ? normalizeDescription(descriptions[id], { origin: 'default' }) : null
  if (a.description?.origin === 'teacher') stats.keepTeacher++
  else if (!fresh) stats.noNew++
  else if (same(a.description, fresh)) stats.sameDesc++
  else {
    patch.description = fresh
    stats.desc++
  }
  // 보이는 것 메모
  const ai = aiContexts[id]
  if (ai) {
    const untouched = !String(a.aiContext ?? '').trim() || a.aiContext === a.aiContextDefault
    if (!untouched) stats.keepAi++
    else if (a.aiContext !== ai) {
      patch.aiContext = ai
      patch.aiContextDefault = ai
      stats.ai++
    }
  }
  if (Object.keys(patch).length) writes.push({ ref: doc.ref, id, title: a.title, patch })
}

console.log(`교과서 명화 작품 문서 ${stats.total}개`)
console.log(`- 작품 설명 바꿈: ${stats.desc}개 (선생님이 고쳐서 그대로 둠 ${stats.keepTeacher}개, 이미 같음 ${stats.sameDesc}개, 새 설명 없음 ${stats.noNew}개)`)
console.log(`- 보이는 것 메모 바꿈: ${stats.ai}개 (선생님이 고쳐서 그대로 둠 ${stats.keepAi}개)`)
for (const w of writes.slice(0, 8)) console.log(`  · ${w.id} ${w.title}: ${Object.keys(w.patch).filter((k) => k !== 'aiContextDefault').join(', ')}`)
if (writes.length > 8) console.log(`  · … 모두 ${writes.length}개 문서`)
if (dryRun) {
  console.log('\n(--dry-run: 아무것도 바꾸지 않았어요. 바꾸려면 --dry-run 없이 다시 실행)')
  process.exit(0)
}
for (let i = 0; i < writes.length; i += 400) {
  const batch = db.batch()
  for (const w of writes.slice(i, i + 400)) batch.update(w.ref, { ...w.patch, updatedAt: FieldValue.serverTimestamp() })
  await batch.commit()
}
console.log(`\n바꿨어요: 문서 ${writes.length}개`)
process.exit(0)
