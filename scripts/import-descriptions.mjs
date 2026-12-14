// 직접 채운 작품 설명 가져오기 (OpenAI API 없이) — 내 컴퓨터에서 실행
//   node scripts/import-descriptions.mjs --kit        ← 아직 새 설명이 없는 작품 목록(작업목록.md)과 AI에게 줄 지시문(지시문.md)을 만듦
//   node scripts/import-descriptions.mjs --check      ← 넣은 파일을 검사만 (아무것도 바꾸지 않음)
//   node scripts/import-descriptions.mjs              ← 검사 후 public/presets/descriptions.json(·aicontext.json)에 넣음
//   --strict  기준(scripts/lib/description-rules.mjs)에 걸리는 것이 하나라도 있으면 그 작품은 넣지 않음
//
// 넣는 곳: scripts/manual-descriptions/tb-048.json 처럼 작품마다 파일 하나 (파일 이름 = presetId)
//   모양은 scripts/manual-descriptions/_예시.json 과 같음:
//   { "g34": { "lead": "...", "qa": [{ "key": "why", "a": "..." }, ...] }, "g56": { ... },
//     "terms": [{ "word": "벽화", "meaning": "..." }], "sources": ["https://..."], "aiContext": "(선택) 그림에 보이는 것 메모" }
//   - qa의 key: why / who / title / look / owners / after (질문 글 "q"로 써도 됨)
//   - 어려운 낱말은 글에서 처음 나오는 곳을 [[낱말]]로 감싸고 terms에 풀이 (빠뜨려도 terms에 있으면 자동으로 표시)
// 넣은 다음: node scripts/sync-descriptions.mjs --dry-run → node scripts/sync-descriptions.mjs (이미 저장된 반 작품에 반영)
// 새로 교과서 명화를 추가하는 반은 public/presets/descriptions.json을 바로 씀 (배포하면 적용)
// ※ scripts/build-descriptions.mjs는 --force나 --only를 주지 않으면 설명이 이미 있는 작품을 다시 쓰지 않으므로 넣은 설명이 덮어써지지 않음
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs'
import { WRITE_SYSTEM, checkDescription } from './lib/description-rules.mjs'
import { normalizeDescription, QUESTIONS } from '../src/lib/description.js'

const DIR = 'scripts/manual-descriptions'
const LIST = 'scripts/textbook-list.json'
const PRESETS = 'public/presets/artworks.json'
const OUT = 'public/presets/descriptions.json'
const OUT_AICONTEXT = 'public/presets/aicontext.json'
const RESULTS = 'scripts/.description-results.json'

const args = process.argv.slice(2)
const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, '')) : fallback)
const list = readJson(LIST, [])
const byId = new Map(list.map((it) => [it.presetId, it]))
const out = readJson(OUT, {})
const aiContext = readJson(OUT_AICONTEXT, {})
const results = readJson(RESULTS, {})
mkdirSync(DIR, { recursive: true })

// ══ --kit: 작업목록.md + 지시문.md ══
if (args.includes('--kit')) {
  const presets = new Map(readJson(PRESETS, []).map((p) => [p.presetId, p]))
  // "새 설명" = build-descriptions.mjs가 이번 기준으로 만든 것(검사 기록에 오류 없이 있음) 또는 직접 넣은 것
  const isNew = (id) => results[id] && !results[id].error
  const todo = list.filter((it) => !isNew(it.presetId))
  const cell = (s) => String(s ?? '').replace(/\|/g, '\\|')
  const wikiEn = (it) => (it.wiki ? `[영어 위키백과](https://en.wikipedia.org/wiki/${encodeURIComponent(it.wiki.replace(/ /g, '_'))})` : '')
  const wikiKo = (it) => `[한국어 위키백과 검색](https://ko.wikipedia.org/w/index.php?search=${encodeURIComponent(it.titleKo)})`
  const md = [
    '# 직접 채울 작품 설명 목록',
    '',
    `만든 날: ${new Date().toISOString().slice(0, 10)} · ${todo.length}점 (OpenAI 사용 한도로 새 설명을 만들지 못한 작품)`,
    '',
    '작품마다 `scripts/manual-descriptions/<presetId>.json` 파일을 만들어 넣어요. 방법은 같은 폴더의 README.md를 보세요.',
    '',
    '| presetId | 작품 | 화가 | 연도 | 소장처 | 참고 자료 | 그림 |',
    '|---|---|---|---|---|---|---|',
    ...todo.map((it) => {
      const p = presets.get(it.presetId)
      return `| ${it.presetId} | ${cell(it.titleKo)} (${cell(it.title)}) | ${cell(it.artistKo || it.artist)} | ${cell(it.year)} | ${cell(it.collection)} | ${wikiKo(it)} · ${wikiEn(it)} | ${p?.sourceUrl ? `[위키미디어 공용](${p.sourceUrl})` : ''} |`
    }),
    '',
  ].join('\n')
  writeFileSync(`${DIR}/작업목록.md`, md)
  const keys = QUESTIONS.map((q) => `  "${q.key}" = ${q.q}`).join('\n')
  const prompt = [
    '# 작품 설명을 AI(ChatGPT 등)에게 부탁할 때 붙여 넣는 지시문',
    '',
    '아래 "지시문" 전체를 붙여 넣고, 맨 아래 [작품]과 [참고 자료]에 그 작품의 정보와 위키백과 글을 붙여 넣으세요.',
    '그림 파일(위키미디어 공용 링크에서 내려받은 것)도 함께 올리면 "작품의 어떤 부분을 자세히 볼까요?" 답이 정확해져요.',
    '나온 JSON을 `scripts/manual-descriptions/<presetId>.json`으로 저장하세요.',
    '',
    '---',
    '',
    '## 지시문',
    '',
    '```text',
    WRITE_SYSTEM,
    '',
    '[출력 모양] 아래 JSON 하나만 출력해. 설명 글이나 ```는 붙이지 마.',
    '{',
    '  "g34": { "lead": "3~4학년용 첫 글", "qa": [ { "key": "why", "a": "답" } ] },',
    '  "g56": { "lead": "5~6학년용 첫 글", "qa": [ { "key": "look", "a": "답" } ] },',
    '  "terms": [ { "word": "낱말", "meaning": "쉬운 뜻 한 문장" } ],',
    '  "sources": [ "참고한 글의 주소" ],',
    '  "aiContext": "그림에 실제로 보이는 것만 위치·색·모양으로 8~12줄 (해석·이름 없이)"',
    '}',
    'qa의 key는 아래 중에서:',
    keys,
    '',
    '[작품]',
    '제목: (작업목록.md의 작품 이름) / 화가: / 연도: / 소장처:',
    '',
    '[참고 자료]',
    '(위키백과 등의 글을 여기에 붙여 넣기)',
    '```',
    '',
  ].join('\n')
  writeFileSync(`${DIR}/지시문.md`, prompt)
  console.log(`${DIR}/작업목록.md (${todo.length}점), ${DIR}/지시문.md 를 만들었어요.`)
  process.exit(0)
}

// ══ 가져오기 ══
const checkOnly = args.includes('--check')
const strict = args.includes('--strict')
const files = readdirSync(DIR).filter((f) => /^tb-\d+\.json$/i.test(f)).sort()
if (!files.length) {
  console.log(`${DIR} 에 tb-048.json 같은 파일이 없어요. (README.md를 보세요)`)
  process.exit(0)
}
const report = []
let imported = 0
for (const file of files) {
  const id = file.replace(/\.json$/i, '').toLowerCase()
  if (!byId.has(id)) {
    report.push(`✗ ${file}: 교과서 명화 목록(scripts/textbook-list.json)에 없는 presetId예요.`)
    continue
  }
  let raw
  try {
    raw = readJson(`${DIR}/${file}`)
  } catch (e) {
    report.push(`✗ ${file}: JSON 모양이 깨졌어요 (${e.message.split('\n')[0]}). 따옴표·쉼표를 확인해 주세요.`)
    continue
  }
  const sources = (Array.isArray(raw.sources) ? raw.sources : out[id]?.sources ?? []).filter((s) => typeof s === 'string').slice(0, 10)
  const desc = normalizeDescription(raw, { origin: 'default' })
  if (!desc?.g34?.lead || !desc?.g56?.lead) {
    report.push(`✗ ${file}: g34·g56의 lead(첫 글)가 비어 있어요.`)
    continue
  }
  const description = { ...desc, sources, origin: 'default' }
  const problems = checkDescription(description)
  const title = byId.get(id).titleKo
  const lines = problems.map((p) => `    - ${p.where} (기준 ${p.rule}): ${p.reason}`)
  if (strict && problems.length) {
    report.push(`✗ ${id} ${title}: 기준에 걸려서 넣지 않았어요 (--strict)\n${lines.join('\n')}`)
    continue
  }
  report.push(`${problems.length ? '△' : '✓'} ${id} ${title}: qa ${desc.g34.qa.length}·${desc.g56.qa.length}개, 낱말 ${desc.terms.length}개${problems.length ? `, 기준에 걸린 것 ${problems.length}개 (그래도 넣음)\n${lines.join('\n')}` : ''}`)
  if (checkOnly) continue
  out[id] = description
  if (typeof raw.aiContext === 'string' && raw.aiContext.trim()) aiContext[id] = raw.aiContext.trim().slice(0, 1500)
  results[id] = { manual: true, problems, file } // --kit 목록에서 빠짐
  imported++
}
console.log(report.join('\n'))
if (checkOnly) {
  console.log(`\n검사만 했어요 (${files.length}개 파일). 넣으려면 --check 없이 실행하세요.`)
} else {
  writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n')
  writeFileSync(OUT_AICONTEXT, JSON.stringify(aiContext, null, 1) + '\n')
  writeFileSync(RESULTS, JSON.stringify(results, null, 1))
  console.log(`\n${imported}점을 public/presets/descriptions.json에 넣었어요.`)
  console.log('다음: node scripts/sync-descriptions.mjs --dry-run  (이미 저장된 반 작품에 몇 개가 바뀌는지 보기) → 괜찮으면 --dry-run 없이 실행')
}
