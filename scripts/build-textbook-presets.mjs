// 교과서 명화 추천 목록 만들기
//   node scripts/build-textbook-presets.mjs          ← 지난번에 실패한 작품·목록에서 고친 작품만 다시 찾음
//   node scripts/build-textbook-presets.mjs --fresh  ← 115점 모두 처음부터
// scripts/textbook-list.json(115점) → public/presets/artworks.json + scripts/textbook-report.md
//
// 이미지 파일 찾는 순서 (작품마다)
//   1) 항목에 file이 있으면 그 파일 (교사가 직접 고칠 때 쓰는 칸)
//   2) wiki가 있으면 en.wikipedia.org의 그 문서 대표 이미지 (prop=pageimages, piprop=name)
//   3) 없거나 실패하면 commons.wikimedia.org에서 search 첫 번째 검색어(안 되면 두 번째…)로
//      파일 검색(generator=search, gsrnamespace=6) → jpg/png 중 검색 순위가 가장 높은 파일
// 고른 파일은 commons API(prop=imageinfo, iiprop=url|size|extmetadata)로 정보를 가져옴
//   imageUrl = iiurlwidth=843의 thumburl, thumbUrl = iiurlwidth=400의 thumburl
// 라이선스: extmetadata.LicenseShortName이 Public domain / PD로 시작 / CC0 / 공공누리(KOGL) 제1유형일 때만 저장
//
// 확인한 공식 문서 (2026-12):
//   https://www.mediawiki.org/wiki/API:Action_API
//   https://www.mediawiki.org/wiki/Extension:PageImages#API   (pageimage 필드, File: 접두어 없음, pilicense 기본 free)
//   https://www.mediawiki.org/wiki/API:Imageinfo               (iiurlwidth는 같은 너비 또는 더 큰 정해진 크기로 올 수 있음)
//   https://www.mediawiki.org/wiki/API:Search, API:Query#Generators (generator 결과는 순서가 보장되지 않음 → index로 정렬)
//   https://www.mediawiki.org/wiki/API:Etiquette               (User-Agent 필수, 한 번에 하나씩, maxlag)
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync } from 'node:fs'

const UA = 'GeurimChinguNote-preset-builder/1.0 (school art education project)'
const WIKI = 'https://en.wikipedia.org/w/api.php'
const COMMONS = 'https://commons.wikimedia.org/w/api.php'
const LIST = 'scripts/textbook-list.json'
const OUT_DIR = 'public/presets'
const OUT = `${OUT_DIR}/artworks.json`
const OLD = `${OUT_DIR}/artworks-aic.json`
const REPORT = 'scripts/textbook-report.md'
const CACHE = 'scripts/.textbook-cache.json' // 지난 실행 결과 (다시 실행할 때 실패한 작품만 찾기)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let lastRequest = 0
async function api(base, params) {
  // 요청 사이 0.5초 쉬기 (한 번에 하나씩)
  const wait = lastRequest + 500 - Date.now()
  if (wait > 0) await sleep(wait)
  const url = `${base}?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', maxlag: '5', ...params })}`
  for (let attempt = 1; attempt <= 6; attempt++) {
    lastRequest = Date.now()
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip' } })
    const data = res.ok ? await res.json().catch(() => null) : null
    const code = data?.error?.code
    if (res.status === 429 || code === 'maxlag' || code === 'ratelimited' || res.status >= 500) {
      // 서버가 Retry-After(초)를 주면 그만큼, 아니면 5초·10초·15초… 기다렸다 다시
      const retryAfter = Number(res.headers.get('retry-after')) || 0
      await sleep(Math.max(retryAfter * 1000, 5000 * attempt))
      continue
    }
    if (!res.ok || !data) throw new Error(`HTTP ${res.status}`)
    if (data.error) throw new Error(`${data.error.code}: ${data.error.info}`)
    return data
  }
  throw new Error('여러 번 시도했지만 응답이 없음')
}

const isImageFile = (name) => /\.(jpe?g|png)$/i.test(name)
const fileTitle = (name) => (name.startsWith('File:') ? name : `File:${name}`)
const plain = (html) => String(html ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()

/** 2) 위키백과 문서의 대표 이미지 파일 이름 */
async function fromWikipedia(page) {
  const data = await api(WIKI, { prop: 'pageimages', piprop: 'name', titles: page, redirects: '1' })
  const p = data.query?.pages?.[0]
  return p && !p.missing && p.pageimage ? p.pageimage : null
}

/** 3) 공용에서 파일 검색 → jpg/png 중 검색 순위가 가장 높은 것 */
async function fromCommonsSearch(term) {
  const data = await api(COMMONS, { generator: 'search', gsrsearch: term, gsrnamespace: '6', gsrlimit: '15' })
  const pages = (data.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  const hit = pages.find((p) => isImageFile(p.title))
  return hit ? hit.title.replace(/^File:/, '') : null
}

/** 공용 파일 정보: 843px·400px 축소본, 라이선스 등 */
async function fileInfo(name) {
  const base = { titles: fileTitle(name), prop: 'imageinfo', iiprop: 'url|size|extmetadata', iiextmetadatafilter: 'LicenseShortName|License|Artist|Credit' }
  const big = await api(COMMONS, { ...base, iiurlwidth: '843' })
  const page = big.query?.pages?.[0]
  const info = page?.imageinfo?.[0]
  if (!page || page.missing || !info) return null
  const small = await api(COMMONS, { titles: fileTitle(name), prop: 'imageinfo', iiprop: 'url', iiurlwidth: '400' })
  const smallInfo = small.query?.pages?.[0]?.imageinfo?.[0]
  return {
    file: page.title.replace(/^File:/, ''),
    imageUrl: info.thumburl || info.url,
    thumbUrl: smallInfo?.thumburl || info.thumburl || info.url,
    descriptionUrl: info.descriptionurl,
    width: info.width,
    height: info.height,
    license: plain(info.extmetadata?.LicenseShortName?.value),
  }
}

/** 저장해도 되는 라이선스인지 */
export function licenseOk(license) {
  const l = license.trim()
  return (
    /^public domain/i.test(l) ||
    /^PD/i.test(l) ||
    /^CC0/i.test(l) ||
    /(KOGL|공공누리).*(Type\s*1(?!\d)|제\s*1\s*유형|1유형)/i.test(l)
  )
}

async function resolve(item) {
  const tried = []
  // 1) 직접 지정한 파일
  if (item.file) {
    tried.push(`file 칸: ${item.file}`)
    return { name: item.file.replace(/^File:/, ''), how: 'file 칸', tried }
  }
  // 2) 위키백과 대표 이미지
  if (item.wiki) {
    try {
      const name = await fromWikipedia(item.wiki)
      tried.push(`위키백과 "${item.wiki}": ${name ?? '대표 이미지 없음'}`)
      if (name && isImageFile(name)) return { name, how: `위키백과 대표 이미지 ("${item.wiki}")`, tried }
      if (name) tried.push(`  → jpg/png가 아니라서 건너뜀`)
    } catch (e) {
      tried.push(`위키백과 "${item.wiki}": 오류 ${e.message}`)
    }
  }
  // 3) 공용 검색
  for (const term of item.search ?? []) {
    try {
      const name = await fromCommonsSearch(term)
      tried.push(`공용 검색 "${term}": ${name ?? '결과 없음'}`)
      if (name) return { name, how: `공용 검색 ("${term}")`, tried }
    } catch (e) {
      tried.push(`공용 검색 "${term}": 오류 ${e.message}`)
    }
  }
  return { name: null, how: null, tried }
}

function toPreset(item, info) {
  const artist = `${item.artistKo} (${item.artist})`
  return {
    presetId: item.presetId,
    title: item.title,
    titleKo: item.titleKo,
    artist,
    year: item.year,
    collection: item.collection,
    imageUrl: info.imageUrl,
    thumbUrl: info.thumbUrl,
    license: info.license,
    sourceUrl: info.descriptionUrl,
    credit: `${item.artistKo}. ${item.titleKo}, ${item.year}. ${item.collection}. 이미지: Wikimedia Commons, ${info.license}`,
    tags: { era: [item.era], style: [], material: [] },
    region: item.region,
    ...(item.note ? { note: item.note } : {}),
  }
}

async function main() {
  const list = JSON.parse(readFileSync(LIST, 'utf8'))
  mkdirSync(OUT_DIR, { recursive: true })
  // 예전 목록(시카고 미술관)이 있으면 지우지 않고 이름을 바꿔 보관
  // (이 스크립트가 만든 교과서 목록이면 그대로 둠 → 지난 결과로 씀)
  const isOurs = existsSync(OUT) && JSON.parse(readFileSync(OUT, 'utf8')).every?.((p) => String(p.presetId).startsWith('tb-'))
  if (existsSync(OUT) && !isOurs && !existsSync(OLD)) {
    renameSync(OUT, OLD)
    console.log(`기존 ${OUT} → ${OLD} 로 보관`)
  }

  const cache = loadCache(list)
  const saved = []
  const rows = []
  for (const [i, item] of list.entries()) {
    process.stdout.write(`[${i + 1}/${list.length}] ${item.presetId} ${item.titleKo} … `)
    // 지난번에 확실히 끝난 작품(저장·라이선스 탈락·파일 없음)은 다시 묻지 않음
    // (목록 항목을 고쳤으면 다시 찾음 / 처음부터 하려면 --fresh)
    const hit = cache[item.presetId]
    if (hit && hit.key === itemKey(item)) {
      rows.push({ ...hit.row, item })
      if (hit.preset) saved.push(hit.preset)
      console.log(`${hit.row.status} (지난번 결과)`)
      continue
    }
    const row = { item, status: '', file: null, link: null, license: '', how: '', tried: [] }
    let preset = null
    try {
      const r = await resolve(item)
      row.tried = r.tried
      row.how = r.how
      if (!r.name) {
        row.status = '실패: 이미지 파일을 찾지 못함'
      } else {
        const info = await fileInfo(r.name)
        if (!info) {
          row.status = `실패: 공용에 파일 정보가 없음 (${r.name})`
        } else {
          row.file = info.file
          row.link = info.descriptionUrl
          row.license = info.license || '(없음)'
          if (!licenseOk(info.license)) {
            row.status = '라이선스 탈락'
          } else {
            preset = toPreset(item, info)
            saved.push(preset)
            row.status = '저장'
          }
        }
      }
    } catch (e) {
      row.status = `실패: ${e.message}`
    }
    rows.push(row)
    console.log(row.status + (row.file ? ` (${row.file})` : ''))
    // 네트워크 오류가 끼지 않은 결과만 기억 (오류로 다른 단계로 넘어간 결과는 다음에 다시 시도)
    const settled = !row.status.startsWith('실패: ') || row.status === '실패: 이미지 파일을 찾지 못함'
    if (settled && !row.tried.some((t) => t.includes(': 오류 '))) {
      const { item: _omit, ...rest } = row
      cache[item.presetId] = { key: itemKey(item), row: rest, preset }
      writeFileSync(CACHE, JSON.stringify(cache, null, 1) + '\n')
    }
  }

  writeFileSync(OUT, JSON.stringify(saved, null, 2) + '\n')
  writeFileSync(REPORT, report(list.length, saved.length, rows))
  console.log(`\n저장 ${saved.length}/${list.length}점 → ${OUT}`)
  console.log(`보고서 → ${REPORT}`)
}

// 목록 항목이 바뀌었는지 알아보는 값
const itemKey = (item) => JSON.stringify(item)

function loadCache(list) {
  if (process.argv.includes('--fresh') || !existsSync(CACHE)) return bootstrapCache(list)
  return JSON.parse(readFileSync(CACHE, 'utf8'))
}

// 기억 파일이 없을 때: 이미 만든 artworks.json + 보고서에서 "저장"된 작품만 가져옴
function bootstrapCache(list) {
  const cache = {}
  if (process.argv.includes('--fresh') || !existsSync(OUT) || !existsSync(REPORT)) return cache
  const presets = new Map(JSON.parse(readFileSync(OUT, 'utf8')).map((p) => [p.presetId, p]))
  const reportRows = new Map()
  for (const line of readFileSync(REPORT, 'utf8').split('\n')) {
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim().replace(/\\\|/g, '|'))
    if (cells.length === 7 && cells[3] === '저장') reportRows.set(cells[0], cells)
  }
  for (const item of list) {
    const p = presets.get(item.presetId)
    const cells = reportRows.get(item.presetId)
    if (!p || !cells) continue
    const m = cells[5].match(/^\[(.*)\]\((.*)\)$/)
    cache[item.presetId] = {
      key: itemKey(item),
      row: { status: '저장', file: m?.[1] ?? null, link: m?.[2] ?? p.sourceUrl, license: p.license, how: cells[4], tried: [] },
      preset: p,
    }
  }
  return cache
}

// 링크 주소 속 괄호가 마크다운 링크를 끊지 않게
const mdUrl = (url) => String(url ?? '').replace(/\(/g, '%28').replace(/\)/g, '%29')

function report(total, savedCount, rows) {
  const esc = (s) => String(s ?? '').replace(/\|/g, '\\|')
  const failed = rows.filter((r) => r.status !== '저장')
  const lines = [
    '# 교과서 명화 추천 목록 만들기 보고서',
    '',
    `- 만든 때: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} (UTC)`,
    `- 목록: ${total}점 → **저장 ${savedCount}점**, 실패·라이선스 탈락 ${failed.length}점`,
    '- 저장 기준: 위키미디어 공용 LicenseShortName이 Public domain / PD… / CC0 / 공공누리(KOGL) 제1유형',
    '- ⚠ 검색으로 고른 파일은 엉뚱한 그림(다른 작품, 부분 확대, 사진 등)일 수 있어요. **아래 표의 링크를 눌러 교사가 꼭 확인**해 주세요.',
    '  잘못 잡힌 작품은 scripts/textbook-list.json의 그 항목에 "file": "정확한 파일 이름.jpg"를 넣고 스크립트를 다시 실행하면 돼요.',
    '',
    '## 실패하거나 라이선스 탈락한 작품',
    '',
    failed.length ? '| 번호 | 작품 | 결과 | 찾은 파일 | 라이선스 | 시도한 것 |' : '없음',
    failed.length ? '|---|---|---|---|---|---|' : '',
    ...failed.map((r) =>
      `| ${r.item.presetId} | ${esc(r.item.titleKo)} | ${esc(r.status)} | ${r.file ? `[${esc(r.file)}](${mdUrl(r.link)})` : '—'} | ${esc(r.license || '—')} | ${esc(r.tried.join(' / '))} |`,
    ),
    '',
    '## 작품마다 고른 파일',
    '',
    '| 번호 | 작품 | 작가 | 결과 | 찾은 방법 | 파일 (공용 링크) | 라이선스 |',
    '|---|---|---|---|---|---|---|',
    ...rows.map((r) =>
      `| ${r.item.presetId} | ${esc(r.item.titleKo)} | ${esc(r.item.artistKo)} | ${esc(r.status)} | ${esc(r.how ?? '—')} | ${r.file ? `[${esc(r.file)}](${mdUrl(r.link)})` : '—'} | ${esc(r.license || '—')} |`,
    ),
    '',
  ]
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
