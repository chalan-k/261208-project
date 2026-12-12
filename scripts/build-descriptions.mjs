// 교과서 명화 기본 작품 설명 만들기 (내 컴퓨터에서 한 번 실행)
//   node scripts/build-descriptions.mjs --only tb-108,tb-036  ← 이 작품만 (쉼표로 여러 개)
//   node scripts/build-descriptions.mjs --force              ← 이미 있는 설명도 모두 새로 씀
//   node scripts/build-descriptions.mjs                      ← 아직 없는 작품만 (중간에 멈춰도 다시 실행하면 이어서)
//   --refetch       참고 자료(위키백과·공용 이미지 설명)와 그림 보기(visible)를 다시 받음 (없으면 scripts/sources/*.json을 그대로 씀)
//   --sources-only  AI로 설명을 쓰지 않고 참고 자료와 그림 보기만 모아 둠
//   --jobs 3        동시에 만들 작품 수 (기본 3)
// 입력: scripts/textbook-list.json, public/presets/artworks.json(그림 주소)
// 출력: public/presets/descriptions.json (presetId → description), public/presets/aicontext.json (presetId → 보이는 것 메모),
//       scripts/sources/tb-001.json (작품마다 참고 자료 + visible), scripts/descriptions-report.md
//
// 1단계 참고 자료: 영어 위키백과 요약 + 본문 최대 15000자, 한국어 위키백과 요약 + 본문 최대 8000자,
//   화가 문서 요약(한국어·영어), 위키미디어 공용 그림 파일의 설명(extmetadata ImageDescription)
//   확인한 문서: mediawiki.org Extension:TextExtracts#API(exchars는 1200자까지라 본문 전체를 받아 자름), API:Langlinks, API:Search,
//     API:Imageinfo(iiprop=extmetadata), Wikimedia REST page/summary, Wikimedia APIs/Rate limits(429면 Retry-After)
// 2단계 그림 직접 보기: 그림을 받아 Responses API input_image(base64)로 보내 "보이는 것" 8~12개(위치·색·모양)
//   → sources의 visible, aicontext.json(루미가 보는 "보이는 것 메모"), 3단계의 "자세히 볼 부분" 답의 근거
// 3단계: 1차 쓰기 → 2차 검사(같은 모델 + 코드 검사 scripts/lib/description-rules.mjs) → 고쳐 쓰기 최대 2번
//   확인한 문서 (2026-12-12, developers.openai.com/api/docs): models(gpt-6.3-astra = 가장 좋은 모델, 모든 최신 모델은 이미지 입력),
//     guides/images-vision(input_image: image_url = URL 또는 data URL, detail), guides/structured-outputs(text.format json_schema strict)
// 모델: .env의 DESC_MODEL (없으면 gpt-6.3-astra). 앱(루미)이 쓰는 OPENAI_MODEL은 바꾸지 않음
// OPENAI_API_KEY는 .env(없으면 .env.local)에서 읽음. 코드·커밋에 넣지 않음 (.gitignore: .env*)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import {
  WRITE_SYSTEM, REVIEW_SYSTEM, REVIEW_SCHEMA, VISIBLE_SYSTEM, VISIBLE_SCHEMA, visibleText, checkDescription,
} from './lib/description-rules.mjs'

const UA = 'GeurimChinguNote-preset-builder/1.0 (school art education project)'
const LIST = 'scripts/textbook-list.json'
const PRESETS = 'public/presets/artworks.json'
const OUT = 'public/presets/descriptions.json'
const OUT_AICONTEXT = 'public/presets/aicontext.json'
const REPORT = 'scripts/descriptions-report.md'
const SRC_DIR = 'scripts/sources'
const MAX_EN = 15000
const MAX_KO = 8000
const MAX_FIX = 2
const DEFAULT_MODEL = 'gpt-6.3-astra'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── 환경 변수 (.env → .env.local)
for (const file of ['.env', '.env.local']) {
  if (!existsSync(file)) continue
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/)
    if (m && !process.env[m[1]] && m[2].trim()) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '')
  }
}
const MODEL = process.env.DESC_MODEL || DEFAULT_MODEL

const args = process.argv.slice(2)
const argValue = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
const only = argValue('--only') ? new Set(argValue('--only').split(',').map((s) => s.trim())) : null
const force = args.includes('--force')
const refetch = args.includes('--refetch')
const sourcesOnly = args.includes('--sources-only')
const JOBS = Math.max(1, Number(argValue('--jobs')) || 3)

// ── 위키백과·공용 (한 번에 하나씩, 0.5초 간격, 429·5xx면 기다렸다 다시)
let queue = Promise.resolve()
function getJson(url) {
  const run = queue.then(() => getJsonNow(url))
  queue = run.catch(() => {}).then(() => sleep(500))
  return run
}
async function getJsonNow(url) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA, Accept: 'application/json' } })
    if (res.status === 404) return null
    if (res.status === 429 || res.status >= 500) {
      const ra = Number(res.headers.get('retry-after')) || 0
      await sleep(Math.max(ra * 1000, 5000 * attempt))
      continue
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
    const data = await res.json()
    if (data?.error?.code === 'maxlag') {
      await sleep(5000 * attempt)
      continue
    }
    if (data?.error) throw new Error(`${data.error.code}: ${data.error.info}`)
    return data
  }
  throw new Error('위키백과가 여러 번 응답하지 않음')
}
const api = (host, params) =>
  getJson(`https://${host}/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', maxlag: '5', ...params })}`)
const wp = (lang, params) => api(`${lang}.wikipedia.org`, params)
const summary = (lang, title) =>
  getJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`).catch(() => null)

/** 문서 본문(최대 max자)과 한국어 문서 제목 */
async function article(lang, title, max) {
  const data = await wp(lang, { prop: 'extracts|langlinks|info', explaintext: '1', exsectionformat: 'plain', lllang: 'ko', inprop: 'url', redirects: '1', titles: title })
  const p = data?.query?.pages?.[0]
  if (!p || p.missing) return null
  return { title: p.title, url: p.fullurl, text: String(p.extract ?? '').slice(0, max), ko: p.langlinks?.[0]?.title ?? null }
}

// 검색 결과가 작품과 상관있는지: 문서 제목에 작품·화가·검색어의 낱말이 하나라도 있어야 씀
const GENERIC = new Set(['art', 'arts', 'painting', 'paintings', 'portrait', 'the', 'of', 'and', 'with', 'self', 'mural', 'museum', 'attr', 'unknown', '작자', '미상', '그림', '전칭'])
function relevant(title, item) {
  const words = [item.titleKo, item.title, item.artistKo, item.artist, ...(item.search ?? [])]
    .join(' ')
    .toLowerCase()
    .split(/[^0-9a-z가-힣à-ÿ]+/)
    .filter((w) => w.length >= 2 && !GENERIC.has(w))
  const t = title.toLowerCase()
  return words.some((w) => t.includes(w))
}
async function searchTitle(lang, term, item) {
  const data = await wp(lang, { list: 'search', srsearch: term, srlimit: '3', srnamespace: '0' })
  return (data?.query?.search ?? []).map((r) => r.title).find((t) => relevant(t, item)) ?? null
}
/** 검색으로 문서 찾기: 한국 작품은 한국어 위키백과를 먼저, 나머지는 영어 먼저 */
async function searchArticle(item) {
  const base = item.titleKo?.replace(/\(.*\)/, '').trim()
  const artistKo = cleanArtist(item.artistKo)
  const album = item.titleKo?.match(/\(([^)]+)\)/)?.[1] // "씨름(단원 풍속도첩)" → 화첩 문서
  const koTerms = [...new Set([album, artistKo && `${artistKo} ${base}`, base, ...(item.search ?? []).filter((x) => /[가-힣]/.test(x))].filter(Boolean))]
  const enTerms = [...new Set([item.title, ...(item.search ?? []).filter((s) => !/[가-힣]/.test(s))].filter(Boolean))]
  const order = item.region === '한국' ? [['ko', koTerms], ['en', enTerms]] : [['en', enTerms], ['ko', koTerms]]
  for (const [lang, terms] of order) {
    for (const term of terms) {
      const hit = await searchTitle(lang, term, item)
      if (hit) return { lang, title: hit, how: `${lang === 'en' ? '영어' : '한국어'} 검색 "${term}" → ${hit}` }
    }
  }
  return null
}
/** "신사임당(전칭)", "이명기·김홍도", "작자 미상(고구려)" → 검색에 쓸 화가 이름 (없으면 null) */
function cleanArtist(name) {
  const first = String(name ?? '').split(/[·,]/)[0].replace(/\(.*\)/, '').trim()
  return !first || /작자\s*미상|unknown/i.test(first) ? null : first
}
const stripHtml = (html) => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

/** 위키미디어 공용 그림 파일 설명 (extmetadata) */
async function commonsInfo(preset) {
  const file = decodeURIComponent(String(preset?.sourceUrl ?? '').split('/wiki/')[1] ?? '')
  if (!/^File:/i.test(file)) return null
  const data = await api('commons.wikimedia.org', { prop: 'imageinfo', iiprop: 'extmetadata', titles: file })
  const meta = data?.query?.pages?.[0]?.imageinfo?.[0]?.extmetadata ?? {}
  const pick = (k) => stripHtml(meta[k]?.value).slice(0, 2000)
  const out = { file, url: preset.sourceUrl, description: pick('ImageDescription'), objectName: pick('ObjectName'), artist: pick('Artist'), date: pick('DateTimeOriginal') }
  return out.description || out.objectName ? out : null
}

/** 1단계: 작품 하나의 참고 자료 */
async function gatherSources(item, preset) {
  const out = { en: null, ko: null, artist: null, artistEn: null, commons: null, how: '' }
  let enTitle = item.wiki ?? null
  let koTitle = null
  if (enTitle) out.how = `wiki "${enTitle}"`
  const take = async (lang, title, max) => {
    const [s, a] = [await summary(lang, title), await article(lang, title, max)]
    return a ? { title: a.title, url: a.url, description: s?.description ?? '', summary: s?.extract ?? '', text: a.text, ko: a.ko } : null
  }
  if (enTitle) out.en = await take('en', enTitle, MAX_EN)
  if (!out.en) {
    const hit = await searchArticle(item)
    if (hit) {
      out.how = (out.how ? `${out.how} 없음 → ` : '') + hit.how
      if (hit.lang === 'en') out.en = await take('en', hit.title, MAX_EN)
      else koTitle = hit.title
    }
  }
  koTitle ??= out.en?.ko ?? null
  if (koTitle) out.ko = await take('ko', koTitle, MAX_KO)
  // 화가 문서 요약 (한국어, 영어)
  const artistKo = cleanArtist(item.artistKo)
  if (artistKo) {
    const s = await summary('ko', artistKo)
    if (s?.extract && s.type !== 'disambiguation') out.artist = { title: s.title, url: s.content_urls?.desktop?.page ?? '', summary: s.extract.slice(0, 2500), description: s.description ?? '' }
  }
  const artistEn = cleanArtist(item.artist)
  if (artistEn) {
    const s = await summary('en', artistEn)
    if (s?.extract && s.type !== 'disambiguation') out.artistEn = { title: s.title, url: s.content_urls?.desktop?.page ?? '', summary: s.extract.slice(0, 2500), description: s.description ?? '' }
  }
  out.commons = await commonsInfo(preset).catch(() => null)
  for (const k of ['en', 'ko']) if (out[k]) delete out[k].ko
  return out
}

// ── OpenAI (Responses API + Structured Outputs)
let client = null
async function openai() {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY를 .env(또는 .env.local)에 넣어 주세요.')
  const OpenAI = (await import('openai')).default
  return (client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY }))
}
async function structured({ instructions, content, name, schema, effort = 'medium', maxOutputTokens = 20000 }) {
  const c = await openai()
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await c.responses.create(
        {
          model: MODEL,
          reasoning: { effort },
          instructions,
          input: [{ role: 'user', content }],
          store: false,
          max_output_tokens: maxOutputTokens,
          text: { format: { type: 'json_schema', name, strict: true, schema } },
        },
        { timeout: 300_000, maxRetries: 2 },
      )
      if (r.status === 'incomplete') throw new Error(`응답이 끝나지 않음: ${r.incomplete_details?.reason ?? 'unknown'}`)
      for (const item of r.output ?? []) for (const part of item.content ?? []) if (part.type === 'refusal') throw new Error(`모델이 거절함: ${part.refusal}`)
      return JSON.parse(r.output_text)
    } catch (e) {
      if (attempt === 3) throw e
      await sleep(3000 * attempt)
    }
  }
}

/** 2단계: 그림 직접 보기 → [{ place, color, shape }] */
async function lookAtPicture(preset) {
  const url = preset?.imageUrl || preset?.thumbUrl
  if (!url) return null
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`그림을 받지 못함 HTTP ${res.status}`)
  const type = (res.headers.get('content-type') || 'image/jpeg').split(';')[0]
  const b64 = Buffer.from(await res.arrayBuffer()).toString('base64')
  const r = await structured({
    instructions: VISIBLE_SYSTEM,
    content: [
      { type: 'input_text', text: '이 그림에 실제로 보이는 것을 적어 줘.' },
      { type: 'input_image', image_url: `data:${type};base64,${b64}`, detail: 'high' },
    ],
    name: 'visible_items',
    schema: VISIBLE_SCHEMA,
    effort: 'low',
  })
  return r.items
}

function promptInput(item, src) {
  const lines = [
    '[작품 정보]',
    `제목(한글): ${item.titleKo}`,
    `원제목: ${item.title}`,
    `화가: ${item.artistKo} (${item.artist})`,
    `연도: ${item.year ?? ''}`,
    `소장처: ${item.collection ?? ''}`,
    `지역: ${item.region ?? ''}`,
    item.note ? `선생님 메모(꼭 지킬 것): ${item.note}` : '',
  ]
  let n = 1
  const add = (label, text) => text && lines.push('', `[참고 자료 ${n++}: ${label}]`, text)
  if (src.en) {
    add(`영어 위키백과 "${src.en.title}" 요약`, [src.en.description, src.en.summary].filter(Boolean).join(' — '))
    add(`영어 위키백과 "${src.en.title}" 본문`, src.en.text)
  }
  if (src.ko) {
    add(`한국어 위키백과 "${src.ko.title}" 요약`, [src.ko.description, src.ko.summary].filter(Boolean).join(' — '))
    add(`한국어 위키백과 "${src.ko.title}" 본문`, src.ko.text)
  }
  if (src.artist) add(`한국어 위키백과 화가 문서 "${src.artist.title}" 요약`, [src.artist.description, src.artist.summary].filter(Boolean).join(' — '))
  if (src.artistEn) add(`영어 위키백과 화가 문서 "${src.artistEn.title}" 요약`, [src.artistEn.description, src.artistEn.summary].filter(Boolean).join(' — '))
  if (src.commons) add(`위키미디어 공용 그림 파일 설명 "${src.commons.file}"`, [src.commons.objectName, src.commons.description, src.commons.date].filter(Boolean).join(' / '))
  if (n === 1) lines.push('', '[참고 자료 없음] 작품 정보와 그림에 보이는 것만으로 쓰고, 모르는 것은 쓰지 마.')
  lines.push('', '[그림에 실제로 보이는 것] (위치: 모양 (색))', visibleText(src.visible) || '(없음 — look 질문은 빼)')
  return lines.filter((l) => l !== '').join('\n')
}

const DESCRIBE_SCHEMA_PROMISE = import('../netlify/lib/prompts.mjs').then((m) => m.describeSchema(0))

/** 3단계: 쓰기 → 검사(모델 + 코드) → 고쳐 쓰기(최대 2번) */
async function writeDescription(item, src) {
  const { normalizeDescription } = await import('../src/lib/description.js')
  const schema = await DESCRIBE_SCHEMA_PROMISE
  const material = promptInput(item, src)
  const sources = [src.en?.url, src.ko?.url, src.artist?.url, src.artistEn?.url, src.commons?.url].filter(Boolean)
  const norm = (raw) => normalizeDescription({ ...raw, sources }, { origin: 'default' })
  const asText = (d) =>
    JSON.stringify({ g34: d.g34, g56: d.g56, terms: d.terms }, null, 1)

  let d = norm(await structured({ instructions: WRITE_SYSTEM, content: [{ type: 'input_text', text: material }], name: 'artwork_description', schema }))
  const history = []
  for (let round = 0; ; round++) {
    const code = checkDescription(d)
    const review = await structured({
      instructions: REVIEW_SYSTEM,
      content: [{ type: 'input_text', text: `${material}\n\n[설명]\n${asText(d)}` }],
      name: 'description_review',
      schema: REVIEW_SCHEMA,
    })
    const problems = [...code.map((p) => ({ ...p, by: '코드' })), ...review.problems.map((p) => ({ ...p, by: '모델' }))]
    history.push({ round, problems })
    if (!problems.length || round >= MAX_FIX) return { description: d, problems, rounds: round, history }
    const fixList = problems.map((p) => `- ${p.where} (기준 ${p.rule}, ${p.by} 검사): ${p.reason}`).join('\n')
    d = norm(
      await structured({
        instructions: WRITE_SYSTEM,
        content: [{ type: 'input_text', text: `${material}\n\n[지난번 설명]\n${asText(d)}\n\n[고칠 점] 아래를 모두 고쳐서 설명 전체를 다시 써. 고칠 점이 없는 답은 그대로 둬도 돼. 자료로 고칠 수 없는 답은 그 질문을 빼.\n${fixList}` }],
        name: 'artwork_description',
        schema,
      }),
    )
  }
}

// ── 실행
function readJson(path, fallback) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback
}
const srcPath = (id) => `${SRC_DIR}/${id}.json`

async function main() {
  const list = JSON.parse(readFileSync(LIST, 'utf8'))
  const presets = new Map(readJson(PRESETS, []).map((p) => [p.presetId, p]))
  const out = readJson(OUT, {})
  const aiContext = readJson(OUT_AICONTEXT, {})
  const results = readJson('scripts/.description-results.json', {}) // 리포트용 (검사 결과)
  mkdirSync(SRC_DIR, { recursive: true })
  if (!sourcesOnly) await openai()
  console.log(`모델: ${MODEL}${sourcesOnly ? ' (참고 자료만)' : ''}`)

  const todo = list.filter((it) => (only ? only.has(it.presetId) : force || !out[it.presetId] || sourcesOnly))
  let saveChain = Promise.resolve()
  const save = () =>
    (saveChain = saveChain.then(() => {
      writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n')
      writeFileSync(OUT_AICONTEXT, JSON.stringify(aiContext, null, 1) + '\n')
      writeFileSync('scripts/.description-results.json', JSON.stringify(results, null, 1))
    }))

  let next = 0
  let done = 0
  async function worker() {
    while (next < todo.length) {
      const item = todo[next++]
      const id = item.presetId
      const preset = presets.get(id)
      const tag = `${id} ${item.titleKo}`
      try {
        // 1~2단계: 참고 자료 + 그림 보기 (저장해 둔 것은 --refetch 때만 다시)
        let src = !refetch && existsSync(srcPath(id)) ? JSON.parse(readFileSync(srcPath(id), 'utf8')) : null
        if (!src) {
          src = await gatherSources(item, preset)
          writeFileSync(srcPath(id), JSON.stringify(src, null, 1))
        }
        if (!sourcesOnly && (!src.visible || refetch)) {
          src.visible = await lookAtPicture(preset)
          writeFileSync(srcPath(id), JSON.stringify(src, null, 1))
        }
        if (src.visible?.length) aiContext[id] = `보이는 것 (그림 속 위치: 모양 (색))\n${visibleText(src.visible)}`
        const size = (src.en?.text.length ?? 0) + (src.ko?.text.length ?? 0)
        if (sourcesOnly) {
          console.log(`${tag}: 자료 ${size}자 (${src.how}${src.commons ? ', 공용 설명' : ''})`)
          continue
        }
        // 3단계
        const r = await writeDescription(item, src)
        if (!r.description?.g34.lead) throw new Error('설명이 비어 있음')
        out[id] = r.description
        results[id] = { problems: r.problems, rounds: r.rounds, firstProblems: r.history[0].problems.length, sourceChars: size, how: src.how }
        await save()
        done++
        console.log(`[${done}/${todo.length}] ${tag}: 질문 ${r.description.g34.qa.length}/${r.description.g56.qa.length}, 낱말 ${r.description.terms.length}, 고쳐 쓰기 ${r.rounds}번, ${r.problems.length ? `남은 문제 ${r.problems.length}개` : '검사 통과'}`)
      } catch (e) {
        results[id] = { error: e.message }
        await save()
        console.log(`${tag}: 실패 ${e.message}`)
      }
    }
  }
  await Promise.all(Array.from({ length: JOBS }, worker))
  await save()
  if (!sourcesOnly) writeFileSync(REPORT, report(list, out, results))
  console.log(`\n끝. 설명 ${Object.keys(out).length}/${list.length}점 → ${OUT}, 보고서 ${REPORT}`)
}

function report(list, out, results) {
  const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')
  const made = list.filter((it) => out[it.presetId])
  const passed = made.filter((it) => results[it.presetId] && !results[it.presetId].error && !results[it.presetId].problems?.length)
  const failed = list.filter((it) => results[it.presetId]?.error)
  const few = made.filter((it) => Math.min(out[it.presetId].g34.qa.length, out[it.presetId].g56.qa.length) < 3)
  const notPassed = made.filter((it) => results[it.presetId]?.problems?.length)
  const unknown = made.filter((it) => !results[it.presetId])
  return [
    '# 기본 작품 설명 만들기 보고서',
    '',
    `- 만든 때: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} (UTC), 모델: ${MODEL}`,
    `- 목록 ${list.length}점 → **설명 있음 ${made.length}점**, **검사 통과 ${passed.length}점**, 기준을 못 넘음 ${notPassed.length}점, 실패 ${failed.length}점${unknown.length ? `, 예전 방식으로 만든 것(검사 기록 없음) ${unknown.length}점` : ''}`,
    '- 참고 자료: 영어 위키백과(요약 + 본문 15000자까지), 한국어 위키백과(요약 + 본문 8000자까지), 화가 문서 요약(한국어·영어), 위키미디어 공용 그림 파일 설명',
    '- 그림 직접 보기: 그림을 모델에 보여 주고 "보이는 것" 8~12개 → "자세히 볼 부분" 답과 루미의 보이는 것 메모(public/presets/aicontext.json)',
    '- 검사: 1차 쓰기 → 같은 모델이 기준 1~8 검사 + 코드 검사(문장 수, 금지 표현, [[ ]]·낱말 풀이) → 고쳐 쓰기 최대 2번',
    '- 코드 검사만 다시: `node scripts/check-descriptions.mjs` · 한 작품만 다시: `node scripts/build-descriptions.mjs --only tb-012`',
    '- **학생에게 보이기 전에 한 번 읽어 봐 주세요.**',
    '',
    '## 실패',
    '',
    failed.length ? '| 번호 | 작품 | 까닭 |\n|---|---|---|' : '없음',
    ...failed.map((it) => `| ${it.presetId} | ${esc(it.titleKo)} | ${esc(results[it.presetId].error)} |`),
    '',
    '## 질문이 3개보다 적은 작품 (참고 자료가 모자람)',
    '',
    few.length ? '| 번호 | 작품 | 3~4학년 | 5~6학년 | 참고 자료 |\n|---|---|---|---|---|' : '없음',
    ...few.map((it) => `| ${it.presetId} | ${esc(it.titleKo)} | ${out[it.presetId].g34.qa.length} | ${out[it.presetId].g56.qa.length} | ${esc(results[it.presetId]?.how)} (${results[it.presetId]?.sourceChars ?? '?'}자) |`),
    '',
    '## 다시 써도 기준을 못 넘은 작품',
    '',
    notPassed.length ? '| 번호 | 작품 | 남은 문제 |\n|---|---|---|' : '없음',
    ...notPassed.map((it) => `| ${it.presetId} | ${esc(it.titleKo)} | ${results[it.presetId].problems.map((p) => esc(`${p.where} 기준${p.rule}: ${p.reason}`)).join('<br>')} |`),
    '',
    '## 작품마다',
    '',
    '| 번호 | 작품 | 질문(3~4 / 5~6) | 고쳐 쓰기 | 낱말 | 참고 문서 |',
    '|---|---|---|---|---|---|',
    ...made.map((it) => {
      const d = out[it.presetId]
      const r = results[it.presetId]
      return `| ${it.presetId} | ${esc(it.titleKo)} | ${d.g34.qa.length} / ${d.g56.qa.length} | ${r?.rounds ?? '-'} | ${d.terms.map((t) => esc(t.word)).join(', ')} | ${d.sources.map((u) => `[${esc(decodeURIComponent(u.split('/wiki/')[1] ?? u))}](${u.replace(/\(/g, '%28').replace(/\)/g, '%29')})`).join(' · ')} |`
    }),
    '',
  ].join('\n')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
