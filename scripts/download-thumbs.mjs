// 교과서 명화 카드용 작은 그림을 미리 받아 우리 사이트에 두기 (내 PC에서 한 번 실행)
//   node scripts/download-thumbs.mjs
//
// - public/presets/artworks.json의 작품마다 위키미디어 API(imageinfo, iiurlwidth=640)로 표준 썸네일 주소를 받아
//   public/presets/thumbs/{presetId}.jpg로 저장 (이미 있으면 건너뜀)
//   ※ 위키미디어는 정해진 폭(250·330·500·960·1280…)만 만들어 줌. 640을 보내면 API가 표준 폭(960) 주소를 줌
//     → 받은 그림을 너비 640px·JPG 품질 82로 줄여 저장 (장당 100KB 안팎). PNG 원본도 흰 바탕 JPG로
// - 라이선스는 그 자리에서 다시 확인: Public domain / PD… / CC0 / 공공누리 제1유형만 (scripts/lib/license.mjs, 명화 목록과 같은 규칙)
// - 요청마다 0.5초 쉬고, User-Agent에 앱 이름, 실패하면 3번까지 다시 시도
// - 화면은 thumbs/{presetId}.jpg를 먼저 쓰고, 없으면 위키미디어 주소를 씀 (src/lib/image.js)
// 참고: https://www.mediawiki.org/wiki/API:Imageinfo · https://www.mediawiki.org/wiki/API:Etiquette
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { licenseOk } from './lib/license.mjs'

const UA = 'GeurimChinguNote-thumb-downloader/1.0 (school art education project)'
const COMMONS = 'https://commons.wikimedia.org/w/api.php'
const LIST = 'public/presets/artworks.json'
const OUT_DIR = 'public/presets/thumbs'
const WIDTH = 640
const TRIES = 3
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let lastRequest = 0
/** 0.5초 간격으로 한 번에 하나씩, 실패하면 3번까지 (429·5xx는 Retry-After만큼 더 기다림) */
async function get(url) {
  let lastError
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const wait = lastRequest + 500 - Date.now()
    if (wait > 0) await sleep(wait)
    lastRequest = Date.now()
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } })
      if (res.ok) return res
      lastError = new Error(`HTTP ${res.status}`)
      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get('retry-after')) || 0
        await sleep(Math.max(retryAfter * 1000, 3000 * attempt))
      } else if (res.status !== 408) {
        break // 404·400 등은 다시 해도 같음
      }
    } catch (e) {
      lastError = e
      await sleep(2000 * attempt)
    }
  }
  throw lastError
}

/** sourceUrl(https://commons.wikimedia.org/wiki/File:이름) → File:이름 */
function fileTitle(p) {
  const m = /\/wiki\/(File:[^?#]+)/.exec(p.sourceUrl ?? '')
  return m ? decodeURIComponent(m[1]) : null
}

async function thumbInfo(title) {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    maxlag: '5',
    titles: title,
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
    iiextmetadatafilter: 'LicenseShortName',
    iiurlwidth: String(WIDTH),
  })
  const data = await (await get(`${COMMONS}?${params}`)).json()
  const info = data?.query?.pages?.[0]?.imageinfo?.[0]
  if (!info) throw new Error('위키미디어에 파일이 없음')
  return {
    url: info.thumburl || info.url, // 원본이 640보다 작으면 thumburl 대신 원본
    license: String(info.extmetadata?.LicenseShortName?.value ?? '').replace(/<[^>]+>/g, '').trim(),
  }
}

/** 너비 640px 이하·JPG 품질 82로 줄이기 (PNG는 흰 바탕). sharp는 다른 개발 도구(netlify-cli)에 딸려 설치된 것을 씀
 *  sharp가 없으면: JPG는 받은 그대로(960px, 조금 큼) 저장, PNG는 실패로 남김 → npm i -D sharp 후 다시 */
async function toSmallJpg(buf, type) {
  let sharp
  try {
    sharp = (await import('sharp')).default
  } catch {
    if (/png/i.test(type)) throw new Error('PNG라서 JPG로 바꿔야 하는데 sharp가 없음 (npm i -D sharp)')
    return buf
  }
  return sharp(buf)
    .resize({ width: WIDTH, withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer()
}

async function main() {
  const list = JSON.parse(readFileSync(LIST, 'utf8'))
  mkdirSync(OUT_DIR, { recursive: true })
  const saved = []
  const skipped = []
  const failed = []
  for (const p of list) {
    const out = `${OUT_DIR}/${p.presetId}.jpg`
    const name = `${p.presetId} ${p.titleKo}`
    if (existsSync(out) && statSync(out).size > 0) {
      skipped.push(name)
      continue
    }
    try {
      const title = fileTitle(p)
      if (!title) throw new Error('sourceUrl에 파일 이름이 없음')
      const info = await thumbInfo(title)
      if (!licenseOk(info.license)) throw new Error(`라이선스 ${info.license || '(없음)'}`)
      const res = await get(info.url)
      const type = res.headers.get('content-type') ?? ''
      if (!/^image\/(png|jpe?g)/i.test(type)) throw new Error(`그림 파일이 아님 (${type})`)
      const buf = await toSmallJpg(Buffer.from(await res.arrayBuffer()), type)
      writeFileSync(out, buf)
      saved.push(name)
      console.log(`저장 ${name} (${Math.round(buf.length / 1024)}KB)`)
    } catch (e) {
      failed.push(`${p.titleKo}: ${e.message}`)
      console.log(`실패 ${name}: ${e.message}`)
    }
  }
  console.log(`\n저장 ${saved.length} · 건너뜀 ${skipped.length} · 실패 ${failed.length}${failed.length ? `(${failed.join(', ')})` : ''}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
