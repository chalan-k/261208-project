// 예전 기록에 [오늘]/[전체] 기준 시각(recordAt)을 한 번 채워 넣기 (없는 문서만, 다른 칸은 건드리지 않음)
// - sessions: 마친 감상 = timing.doneAt (없으면 updatedAt), 진행 중 = updatedAt (없으면 timing.startedAt)
// - gallery: 그 감상을 마친 시각 timing.doneAt (없으면 갤러리에 올린 시각 createdAt)
// Firestore는 orderBy 칸이 없는 문서를 결과에서 빼므로, 채우지 않으면 예전 기록이 목록에 안 보임
//
// 사용법 (.env.local의 서비스 계정 값 필요):
//   node scripts/backfill-record-at.mjs          ← 몇 개를 채울지 세기만 (쓰지 않음)
//   node scripts/backfill-record-at.mjs --apply  ← 실제로 채움
import { readFileSync } from 'node:fs'

for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, '')
}
const { db } = await import('../netlify/lib/admin.mjs')
const apply = process.argv.includes('--apply')

const sessions = await db.collection('sessions').get()
const doneAtOf = new Map()
const sessionWrites = []
for (const d of sessions.docs) {
  const s = d.data()
  doneAtOf.set(d.id, s.timing?.doneAt ?? null)
  if (s.recordAt) continue
  const at = s.status === 'done' ? (s.timing?.doneAt ?? s.updatedAt) : (s.updatedAt ?? s.timing?.startedAt)
  if (at) sessionWrites.push([d.ref, at])
}
const gallery = await db.collection('gallery').get()
const galleryWrites = []
for (const d of gallery.docs) {
  const g = d.data()
  if (g.recordAt) continue
  const at = doneAtOf.get(d.id) ?? g.createdAt ?? g.updatedAt
  if (at) galleryWrites.push([d.ref, at])
}
console.log(`sessions ${sessions.size}개 중 채울 것 ${sessionWrites.length}개 · gallery ${gallery.size}개 중 채울 것 ${galleryWrites.length}개`)
if (!apply) {
  console.log('(세기만 했어요. 채우려면 --apply)')
  process.exit(0)
}
const all = [...sessionWrites, ...galleryWrites]
for (let i = 0; i < all.length; i += 400) {
  const batch = db.batch()
  for (const [ref, at] of all.slice(i, i + 400)) batch.update(ref, { recordAt: at })
  await batch.commit()
}
console.log(`채웠어요: ${all.length}개`)
process.exit(0)
