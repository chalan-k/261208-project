// [내보내기] 탭 (기능명세 5-7, 연구·평가용)
// - 반(위쪽 "우리 반"에서 고름) + 기간 → sessions를 한 줄씩 CSV (UTF-8 BOM, 엑셀에서 한글 안 깨짐)
// - 이름은 넣지 않음. 번호만, 별명은 체크했을 때만 (기본 제외)
// - 대화 전체는 한 칸에 JSON, 평가(상/중/하) 빈 열은 맨 끝
import { esc } from '../lib/dom.js'
import { toCsv, downloadCsv } from '../lib/csv.js'
import { listClassSessions, listStudents, getArtwork } from '../lib/store.js'
import { exportHeader, exportRow } from './exportRows.js'

const ms = (ts) => ts?.toMillis?.() ?? (typeof ts === 'number' ? ts : 0)
const startedAt = (s) => ms(s.timing?.startedAt) || ms(s.updatedAt)
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const QUICK = [
  { key: 'today', label: '오늘', days: 0 },
  { key: 'week', label: '최근 7일', days: 6 },
  { key: 'month', label: '최근 30일', days: 29 },
  { key: 'all', label: '전체', days: null },
]

export async function render(panel, ctx) {
  const cls = ctx.currentClass
  if (!cls) {
    panel.innerHTML = `<h2>내보내기</h2><p class="placeholder-text">먼저 [반 설정]에서 반을 만들어 주세요.</p>`
    return
  }

  panel.innerHTML = `
    <h2>내보내기 <span class="sub">${esc(cls.name)} · <span class="mono">${esc(cls.classCode)}</span></span></h2>
    <p class="help">감상 1회가 CSV 한 줄이 돼요. 이름은 들어가지 않아요. 다른 반은 위쪽 "우리 반"에서 바꿔 주세요.</p>

    <section class="section">
      <h3>기간</h3>
      <div class="chips" role="group" aria-label="빠른 기간">
        ${QUICK.map((q) => `<button type="button" class="chip" data-quick="${q.key}" aria-pressed="false">${q.label}</button>`).join('')}
      </div>
      <div class="row">
        <label for="ex-from">시작일</label><input id="ex-from" class="date-input" type="date" />
        <label for="ex-to">끝나는 날</label><input id="ex-to" class="date-input" type="date" />
      </div>
      <label class="check"><input type="checkbox" id="ex-done" checked> 완성한 감상만 (끝나지 않은 감상 빼기)</label>
      <label class="check"><input type="checkbox" id="ex-nick"> 별명 열 넣기 <span class="sub">(기본은 번호만)</span></label>
    </section>

    <section class="section" aria-live="polite">
      <p data-summary>불러오는 중이에요…</p>
      <div class="row">
        <button type="button" class="btn btn--primary" data-download disabled>⬇ CSV 내려받기</button>
        <span class="help">엑셀에서 바로 열 수 있어요 (UTF-8). 마지막 열 "평가(상/중/하)"는 비어 있어요.</span>
      </div>
      <details class="table-view">
        <summary>들어가는 열 보기</summary>
        <p class="help" data-columns></p>
      </details>
    </section>`

  const $ = (sel) => panel.querySelector(sel)
  const from = $('#ex-from')
  const to = $('#ex-to')
  let sessions = []
  let students = []
  const artworks = new Map()

  function setQuick(key) {
    const q = QUICK.find((x) => x.key === key)
    const today = new Date()
    if (q.days == null) {
      from.value = ''
      to.value = ''
    } else {
      const start = new Date()
      start.setDate(today.getDate() - q.days)
      from.value = ymd(start)
      to.value = ymd(today)
    }
    panel.querySelectorAll('[data-quick]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.quick === key)))
    update()
  }

  function selected() {
    const a = from.value ? new Date(`${from.value}T00:00:00`).getTime() : -Infinity
    const b = to.value ? new Date(`${to.value}T23:59:59.999`).getTime() : Infinity
    return sessions
      .filter((s) => {
        const t = startedAt(s)
        return s.status !== 'dropped' && t >= a && t <= b && (!$('#ex-done').checked || s.status === 'done')
      })
      .sort((x, y) => (x.number ?? 0) - (y.number ?? 0) || startedAt(x) - startedAt(y))
  }

  function update() {
    const list = selected()
    const people = new Set(list.map((s) => s.studentUid)).size
    const range = from.value || to.value ? `${from.value || '처음'} ~ ${to.value || '오늘'}` : '전체 기간'
    $('[data-summary]').innerHTML = `<b>${list.length}개</b>의 감상 (학생 ${people}명) · ${esc(range)}`
    $('[data-download]').disabled = !list.length
    $('[data-columns]').textContent = exportHeader({ withNickname: $('#ex-nick').checked }).join(', ')
  }

  panel.addEventListener('click', (e) => {
    const q = e.target.closest('[data-quick]')
    if (q) setQuick(q.dataset.quick)
  })
  for (const el of [from, to]) {
    el.addEventListener('change', () => {
      panel.querySelectorAll('[data-quick]').forEach((b) => b.setAttribute('aria-pressed', 'false'))
      if (from.value && to.value && from.value > to.value) [from.value, to.value] = [to.value, from.value]
      update()
    })
  }
  $('#ex-done').addEventListener('change', update)
  $('#ex-nick').addEventListener('change', update)

  $('[data-download]').addEventListener('click', () => {
    const list = selected()
    const withNickname = $('#ex-nick').checked
    const nick = new Map(students.map((st) => [st.uid, st.nickname ?? '']))
    const csv = toCsv(
      exportHeader({ withNickname }),
      list.map((s) =>
        exportRow(s, { artworkTitle: artworks.get(s.artworkId)?.title ?? '', nickname: nick.get(s.studentUid) ?? '', withNickname }),
      ),
    )
    const span = from.value || to.value ? `_${(from.value || '처음').replaceAll('-', '')}-${(to.value || ymd(new Date())).replaceAll('-', '')}` : '_전체'
    downloadCsv(`감상기록_${cls.classCode}${span}.csv`, csv)
    ctx.notify(`${list.length}개의 감상을 CSV로 내려받았어요.`)
  })

  try {
    ;[sessions, students] = await Promise.all([listClassSessions(cls.classCode), listStudents(cls.classCode)])
    const ids = [...new Set(sessions.map((s) => s.artworkId))].filter(Boolean)
    const found = await Promise.all(ids.map((id) => getArtwork(id).catch(() => null)))
    found.forEach((a, i) => a && artworks.set(ids[i], a))
    setQuick('all')
  } catch (err) {
    console.error(err)
    $('[data-summary]').innerHTML = `<span class="form-error">기록을 불러오지 못했어요. ${
      err?.code === 'permission-denied' ? 'Firestore 보안 규칙을 최신으로 게시했는지 확인해 주세요.' : '인터넷 연결을 확인해 주세요.'
    }</span>`
  }
}
