// 교과서 명화 기본 작품 설명 만들기 (내 컴퓨터에서 한 번 실행)
//   node scripts/build-descriptions.mjs              ← 아직 없는 작품만 만듦 (중간에 멈춰도 다시 실행하면 이어서)
//   node scripts/build-descriptions.mjs --only tb-012 ← 이 작품만 다시 만듦 (쉼표로 여러 개)
//   node scripts/build-descriptions.mjs --sources-only ← AI 없이 참고 자료만 모아 둠(확인용)
// 입력: scripts/textbook-list.json  → 출력: public/presets/descriptions.json (presetId → description), scripts/descriptions-report.md
// 형식은 src/lib/description.js / docs/데이터구조.md
//
// 1) 참고 자료 (위키백과, 요청 사이 0.5초, User-Agent는 build-textbook-presets.mjs와 같은 값)
//    - wiki가 있으면 en.wikipedia.org REST /api/rest_v1/page/summary/제목 + 같은 문서 본문(prop=extracts, explaintext, 앞 6000자)
//    - 한국어 문서가 있으면(prop=langlinks, lllang=ko) ko.wikipedia.org 요약·본문도
//    - wiki가 없으면 search 배열의 검색어로 위키백과 검색(list=search)해 첫 결과
//    확인한 문서 (2026-12): mediawiki.org Extension:TextExtracts#API (exchars는 최대 1200자라 쓰지 않고 본문 전체를 받아 6000자로 자름),
//      API:Langlinks (formatversion=2 → { lang, title }), API:Search, Wikimedia REST API (page/summary: title, description, extract, content_urls),
//      Wikimedia APIs/Rate limits (429면 Retry-After를 따름)
// 2) OpenAI Responses API + Structured Outputs(json_schema, strict) — netlify/lib/openai.mjs의 createStructured, 모델은 앱과 같은 OPENAI_MODEL
//    확인한 문서: developers.openai.com Structured Outputs(strict: 모든 필드 required, additionalProperties false, minItems/maxItems 가능),
//      Responses create(instructions, input, store, max_output_tokens는 추론 토큰 포함, status incomplete / refusal 확인)
// OPENAI_API_KEY·OPENAI_MODEL은 .env(없으면 .env.local)에서 읽음. 코드·커밋에 넣지 않음 (.gitignore: .env*)
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const UA = 'GeurimChinguNote-preset-builder/1.0 (school art education project)'
const LIST = 'scripts/textbook-list.json'
const OUT = 'public/presets/descriptions.json'
const REPORT = 'scripts/descriptions-report.md'
const CACHE = 'scripts/.description-sources.json' // 참고 자료 보관 (다시 실행할 때 위키백과를 또 부르지 않게)
const MAX_SOURCE = 6000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── 환경 변수 (.env → .env.local)
for (const file of ['.env', '.env.local']) {
  if (!existsSync(file)) continue
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/)
    if (m && !process.env[m[1]] && m[2].trim()) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '')
  }
}

const args = process.argv.slice(2)
const onlyArg = args.includes('--only') ? args[args.indexOf('--only') + 1] : null
const only = onlyArg ? new Set(onlyArg.split(',').map((s) => s.trim())) : null
const sourcesOnly = args.includes('--sources-only')

// ── 위키백과 (한 번에 하나씩, 0.5초 간격, 429·5xx면 기다렸다 다시)
let last = 0
async function getJson(url) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const wait = last + 500 - Date.now()
    if (wait > 0) await sleep(wait)
    last = Date.now()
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
const api = (lang, params) =>
  getJson(`https://${lang}.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', maxlag: '5', ...params })}`)
const summary = (lang, title) => getJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`)

/** 문서 본문(앞부분)과 한국어 문서 제목 */
async function article(lang, title) {
  const data = await api(lang, { prop: 'extracts|langlinks|info', explaintext: '1', exsectionformat: 'plain', lllang: 'ko', inprop: 'url', redirects: '1', titles: title })
  const p = data?.query?.pages?.[0]
  if (!p || p.missing) return null
  return { title: p.title, url: p.fullurl, text: String(p.extract ?? '').slice(0, MAX_SOURCE), ko: p.langlinks?.[0]?.title ?? null }
}

// 검색 결과가 작품과 상관있는지: 문서 제목에 작품·화가·검색어의 낱말이 하나라도 있어야 씀
// (예: "Muyongchong hunting mural" → "Funerary art"처럼 엉뚱한 일반 문서를 거름)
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
  const data = await api(lang, { list: 'search', srsearch: term, srlimit: '3', srnamespace: '0' })
  return (data?.query?.search ?? []).map((r) => r.title).find((t) => relevant(t, item)) ?? null
}

/** 작품 하나의 참고 자료 */
/** 검색으로 문서 찾기: 한국 작품은 한국어 위키백과를 먼저, 나머지는 영어 먼저 */
async function searchArticle(item) {
  const base = item.titleKo?.replace(/\(.*\)/, '').trim()
  const artistKo = cleanArtist(item.artistKo)
  // "화가 + 제목"을 먼저 (예: "김홍도 씨름" → 운동 "씨름" 문서가 아니라 그림 문서)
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

async function gatherSources(item) {
  const out = { en: null, ko: null, how: '' }
  let enTitle = item.wiki ?? null
  let koTitle = null
  if (enTitle) out.how = `wiki "${enTitle}"`

  if (enTitle) {
    const [s, a] = [await summary('en', enTitle), await article('en', enTitle)]
    if (a) {
      out.en = { title: a.title, url: a.url, description: s?.description ?? '', summary: s?.extract ?? '', text: a.text }
      koTitle ??= a.ko
    }
  }
  // wiki가 없거나 그 문서가 없으면(예: "Cheonmado") 검색
  if (!out.en) {
    const hit = await searchArticle(item)
    if (hit) {
      out.how = (out.how ? `${out.how} 없음 → ` : '') + hit.how
      if (hit.lang === 'en') {
        const [s, a] = [await summary('en', hit.title), await article('en', hit.title)]
        if (a) {
          out.en = { title: a.title, url: a.url, description: s?.description ?? '', summary: s?.extract ?? '', text: a.text }
          koTitle ??= a.ko
        }
      } else koTitle = hit.title
    }
  }
  if (koTitle) {
    const [s, a] = [await summary('ko', koTitle), await article('ko', koTitle)]
    if (a) out.ko = { title: a.title, url: a.url, description: s?.description ?? '', summary: s?.extract ?? '', text: a.text }
  }
  // 화가 소개용: 한국어 위키백과의 화가 문서 요약 (작품 문서에 화가 이야기가 적을 때가 많음)
  const artistName = cleanArtist(item.artistKo)
  if (artistName) {
    const s = await summary('ko', artistName).catch(() => null)
    if (s?.extract && s.type !== 'disambiguation') {
      out.artist = { title: s.title, url: s.content_urls?.desktop?.page ?? '', summary: s.extract.slice(0, 1500), description: s.description ?? '' }
    }
  }
  return out
}

/** "신사임당(전칭)", "이명기·김홍도", "작자 미상(고구려)" → 검색에 쓸 화가 이름 (없으면 null) */
function cleanArtist(name) {
  const first = String(name ?? '').split(/[·,]/)[0].replace(/\(.*\)/, '').trim()
  return !first || /작자\s*미상/.test(first) ? null : first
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
  for (const [label, s] of [['영어 위키백과', src.en], ['한국어 위키백과', src.ko]]) {
    if (!s) continue
    lines.push('', `[참고 자료 ${n++}: ${label} "${s.title}" 요약]`, [s.description, s.summary].filter(Boolean).join(' — '))
    lines.push('', `[참고 자료 ${n++}: ${label} "${s.title}" 본문 앞부분]`, s.text)
  }
  if (src.artist) {
    lines.push('', `[참고 자료 ${n++}: 한국어 위키백과 화가 문서 "${src.artist.title}" 요약]`, [src.artist.description, src.artist.summary].filter(Boolean).join(' — '))
  }
  if (n === 1) lines.push('', '[참고 자료 없음] 작품 정보만으로 쓰고, 모르는 것은 쓰지 마.')
  return lines.filter((l) => l !== '').join('\n')
}

async function main() {
  const list = JSON.parse(readFileSync(LIST, 'utf8'))
  const out = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {}
  const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {}
  const { normalizeDescription } = await import('../src/lib/description.js')
  const { DESCRIBE_SYSTEM_SOURCES, describeSchema } = await import('../netlify/lib/prompts.mjs')
  const openai = sourcesOnly ? null : await import('../netlify/lib/openai.mjs')
  if (!sourcesOnly && !openai.aiEnabled) {
    console.error('OPENAI_API_KEY와 OPENAI_MODEL을 .env(또는 .env.local)에 넣어 주세요. (참고 자료만 모으려면 --sources-only)')
    process.exit(1)
  }

  const failed = []
  let made = 0
  for (const [i, item] of list.entries()) {
    const id = item.presetId
    if (only ? !only.has(id) : out[id]) continue
    process.stdout.write(`[${i + 1}/${list.length}] ${id} ${item.titleKo} … `)
    try {
      if (!cache[id] || only) {
        cache[id] = await gatherSources(item)
        writeFileSync(CACHE, JSON.stringify(cache, null, 1))
      }
      const src = cache[id]
      if (sourcesOnly) {
        console.log(`자료 ${[src.en && `en "${src.en.title}" ${src.en.text.length}자`, src.ko && `ko "${src.ko.title}" ${src.ko.text.length}자`, src.artist && `화가 "${src.artist.title}"`].filter(Boolean).join(', ') || '없음'} (${src.how})`)
        continue
      }
      const raw = await openai.createStructured({
        instructions: DESCRIBE_SYSTEM_SOURCES,
        input: promptInput(item, src),
        name: 'artwork_description',
        schema: describeSchema(0),
        maxOutputTokens: 12000, // 추론 모델은 생각하는 토큰도 여기에 포함
        timeout: 180_000,
      })
      const description = normalizeDescription(
        { ...raw, sources: [src.en?.url, src.ko?.url, src.artist?.url].filter(Boolean) },
        { origin: 'default' },
      )
      if (!description?.g34.lead) throw new Error('설명이 비어 있음')
      out[id] = description
      writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n')
      made++
      console.log(`완료 (질문 ${description.g34.qa.length}개, 낱말 ${description.terms.length}개)`)
    } catch (e) {
      console.log(`실패: ${e.message}`)
      failed.push({ id, title: item.titleKo, reason: e.message, how: cache[id]?.how ?? '' })
    }
  }
  if (!sourcesOnly) writeFileSync(REPORT, report(list, out, failed, made, cache))
  console.log(`\n이번에 만든 것 ${made}점 · 실패 ${failed.length}점 · 모두 ${Object.keys(out).length}/${list.length}점 → ${OUT}`)
}

function report(list, out, failed, made, cache) {
  const esc = (s) => String(s ?? '').replace(/\|/g, '\\|')
  const few = list.filter((it) => out[it.presetId] && Math.min(out[it.presetId].g34.qa.length, out[it.presetId].g56.qa.length) < 3)
  const lines = [
    '# 기본 작품 설명 만들기 보고서',
    '',
    `- 만든 때: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} (UTC), 모델: ${process.env.OPENAI_MODEL}`,
    `- 목록 ${list.length}점 → **설명 있음 ${Object.keys(out).length}점** (이번 실행에서 만든 것 ${made}점), 실패 ${failed.length}점`,
    '- 참고 자료: 영어·한국어 위키백과(요약 + 본문 앞 6000자). AI에게 "자료에 없는 사실은 쓰지 말 것"을 지시했지만, **학생에게 보이기 전에 한 번 읽어 봐 주세요.**',
    '- 한 작품만 다시 만들기: `node scripts/build-descriptions.mjs --only tb-012`',
    '',
    '## 실패',
    '',
    failed.length ? '| 번호 | 작품 | 까닭 | 참고 자료 |\n|---|---|---|---|' : '없음',
    ...failed.map((f) => `| ${f.id} | ${esc(f.title)} | ${esc(f.reason)} | ${esc(f.how)} |`),
    '',
    '## 질문이 3개보다 적은 작품 (참고 자료가 모자람)',
    '',
    few.length ? '| 번호 | 작품 | 3~4학년 질문 | 5~6학년 질문 | 참고 자료 |\n|---|---|---|---|---|' : '없음',
    ...few.map((it) => `| ${it.presetId} | ${esc(it.titleKo)} | ${out[it.presetId].g34.qa.length} | ${out[it.presetId].g56.qa.length} | ${esc(cache[it.presetId]?.how ?? '')} |`),
    '',
    '## 작품마다 참고한 문서',
    '',
    '| 번호 | 작품 | 질문(3~4 / 5~6) | 낱말 | 참고 문서 |',
    '|---|---|---|---|---|',
    ...list
      .filter((it) => out[it.presetId])
      .map((it) => {
        const d = out[it.presetId]
        return `| ${it.presetId} | ${esc(it.titleKo)} | ${d.g34.qa.length} / ${d.g56.qa.length} | ${d.terms.map((t) => esc(t.word)).join(', ')} | ${d.sources.map((u) => `[${decodeURIComponent(u.split('/wiki/')[1] ?? u)}](${u.replace(/\(/g, '%28').replace(/\)/g, '%29')})`).join(' · ')} |`
      }),
    '',
  ]
  return lines.join('\n')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
