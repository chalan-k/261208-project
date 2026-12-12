// [기록 확인] 탭 (기능명세 5-5, 과정 모니터)
// 1) 반 현황표: onSnapshot 실시간. 번호(별명) · 단계 · 표시 · 루미 대화 · 근거 문장(첫→완성) · 소요 시간 · ⚠
// 2) 학생 상세: 학생 표시(둘러 그린 구역 + 번호)를 겹친 그림, 루미 대화(반응 유형 태그), 첫 감상 | 완성 감상(추가된 문장 형광펜),
//    고쳐 쓰기 기록, 단계별 소요 시간, 확대 횟수, 교사 메모
// 3) 학생별 지난 감상 타임라인
// 4) 반 요약: 반응 유형 분포(가로 막대, SVG), 평균 근거 문장 수(첫→완성), 다음 차시 질문 힌트
import { esc } from '../lib/dom.js'
import { sizedImage } from '../lib/image.js'
import { splitSentences, countEvidenceSentences } from '../lib/metrics.js'
import { listStudents, getArtwork, watchClassSessions, setTeacherNote } from '../lib/store.js'
import { sessionMarks, noteMarks } from '../lib/marks.js'
import { markedImageHtml, bindMarkedImages } from '../components/markLayer.js'

// ── 이름표
const STEPS = [
  { status: null, label: '시작 전' },
  { status: 'looking', label: '② 자세히 보기' },
  { status: 'chatting', label: '③ 루미와 이야기' },
  { status: 'writingFirst', label: '④ 첫 감상' },
  { status: 'reading', label: '⑤ 소개 글' },
  { status: 'writingFinal', label: '⑥ 감상 완성' },
  { status: 'done', label: '✓ 완성' },
]
const stepIndex = (status) => Math.max(0, STEPS.findIndex((s) => s.status === status))

export const RESPONSE_TYPES = {
  list_only: '보이는 것 나열',
  feeling_only: '느낌만 말함',
  no_reason: '까닭을 못 댐',
  color: '색에 반응',
  curious: '궁금해함',
  knowledge_only: '지식만 따로',
  over_guess: '지나친 짐작',
  evidence_linked: '근거와 연결',
  unsure: '모르겠어',
  nonsense: '뜻 없는 말',
  other: '그 밖',
}
// 예비 질문을 쓴 까닭 (lumi-chat이 chat 기록에 남기는 fallbackReason)
const FALLBACK_REASONS = {
  practice: '연습 모드: AI 키·모델이 설정되지 않음',
  api_error: 'AI 호출 오류 (키·모델 이름·사용 한도 확인)',
  parse_error: 'AI 답 형식 오류',
  unsafe_reply: 'AI 답이 안전 검사에 걸림 (작품 정보·칭찬 말·반복 등)',
  timeout: 'AI 답이 20초 안에 오지 않음',
  nonsense: '뜻 없는 말이라 AI를 부르지 않음',
}
// 뜻 없는 말이 이보다 많으면 ⚠ (lumi-chat이 sessions.nonsenseCount에 셈)
const NONSENSE_WARN = 3
const manyNonsense = (s) => (s?.nonsenseCount ?? 0) > NONSENSE_WARN
/** 예비 질문이었던 루미 말에 붙이는 작은 "예비" 표시 (까닭은 마우스를 올리거나 화면 읽기로) */
function fallbackTag(m) {
  const why = FALLBACK_REASONS[m.fallbackReason] ?? '예비 질문 (까닭 기록 없음)'
  return `<span class="tag tag--muted tag--mini" title="${why}">예비<span class="visually-hidden">: ${why}</span></span>`
}
function warnMark(s) {
  const why = [s?.flagged && '부적절한 입력이 있었어요', manyNonsense(s) && `뜻 없는 말을 ${s.nonsenseCount}번 보냈어요`].filter(Boolean)
  if (!why.length) return ''
  const text = why.join(' / ')
  return `<span class="flag" title="${text}">⚠<span class="visually-hidden">${text}</span></span>`
}
const STAGE_LABELS = { description: '기술', analysis: '분석', interpretation: '해석', judgment: '판단' }

// 다음 차시에 많이 쓰면 좋은 발문 (docs/루미_프롬프트.md의 "학생 반응별 질문")
const NEXT_QUESTION = {
  list_only: '보이는 것을 나열만 하는 학생이 많아요 → "가장 먼저 눈에 들어온 것 하나는 그림의 어디에 있나요?"처럼 하나를 골라 위치를 묻기',
  feeling_only: '느낌만 말하는 학생이 많아요 → "그렇게 느끼게 한 부분은 어디일까요? ○○가 보여서 △△ 느낌이 든다고 말해 볼까요?"',
  no_reason: '까닭을 말하지 못하는 학생이 많아요 → "그 부분을 확대해 보세요. 모양과 색이 어떤가요?"로 다시 보게 하기',
  color: '색에 반응하는 학생이 많아요 → "이 색이 다른 색이라면 느낌이 어떻게 달라질까요?"로 분석 단계로 이끌기',
  curious: '궁금증을 가진 학생이 많아요 → 답을 주기보다 "그림 속에서 답의 단서를 찾아볼까요?"',
  knowledge_only: '알게 된 지식만 따로 쓰는 학생이 많아요 → "알게 된 내용을 그림의 어디에서 확인할 수 있을까요?"',
  over_guess: '정보로 지나치게 짐작하는 학생이 많아요 → "그림에서 보이는 걸까요, 짐작한 걸까요? 짐작이라면 \'~인 것 같다\'로"',
  unsure: '"잘 모르겠어"가 많아요 → 표시 하나를 골라 "신나요? 평화로워요?"처럼 느낌 낱말을 고르게 하고 "○○가 보여서 △△ 느낌이 들어요" 문장 틀 주기',
}

// ── 시간
const ms = (ts) => ts?.toMillis?.() ?? (typeof ts === 'number' ? ts : null)
function formatDuration(msValue) {
  if (msValue == null || msValue < 0) return '—'
  const min = Math.round(msValue / 60000)
  if (min < 1) return '1분 안'
  if (min < 60) return `${min}분`
  return `${Math.floor(min / 60)}시간 ${min % 60}분`
}
function formatDate(ts) {
  const v = ms(ts)
  if (!v) return ''
  const d = new Date(v)
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const RANGES = {
  today: { label: '오늘', since: () => new Date().setHours(0, 0, 0, 0) },
  week: { label: '최근 7일', since: () => Date.now() - 7 * 86400000 },
  all: { label: '전체', since: () => 0 },
}

// ── 세션에서 숫자 꺼내기
// 학생 표시 (예전 세션의 핀도 표시로 바꿔 읽음)
const notedMarks = (s) => noteMarks(sessionMarks(s))
function evidence(s) {
  const marks = sessionMarks(s)
  const first = s.metrics?.first?.evidenceSentences ?? (s.firstEssay ? countEvidenceSentences(s.firstEssay, marks) : null)
  const final = s.metrics?.final?.evidenceSentences ?? (s.status === 'writingFinal' && s.finalEssay ? countEvidenceSentences(s.finalEssay, marks) : null)
  return { first, final }
}
function elapsed(s) {
  const start = ms(s.timing?.startedAt)
  if (!start) return null
  return (ms(s.timing?.doneAt) ?? Date.now()) - start
}
const sessionTime = (s) => ms(s.timing?.startedAt) ?? ms(s.updatedAt) ?? 0

let unwatch = null // 탭을 다시 그리면 이전 실시간 구독을 멈춤

export async function render(panel, ctx) {
  unwatch?.()
  unwatch = null
  const cls = ctx.currentClass
  if (!cls) {
    panel.innerHTML = `<h2>기록 확인</h2><p class="placeholder-text">먼저 [반 설정]에서 반을 만들어 주세요.</p>`
    return
  }

  const state = {
    range: 'today',
    sessions: [],
    students: [],
    artworks: new Map(),
    view: 'table', // 'table' | 'detail'
    detailUid: null,
    detailSessionId: null,
  }

  panel.innerHTML = `
    <h2>기록 확인 <span class="sub">${esc(cls.name)} · <span class="mono">${esc(cls.classCode)}</span></span></h2>
    <div data-view></div>`
  const viewBox = panel.querySelector('[data-view]')

  try {
    state.students = await listStudents(cls.classCode)
  } catch (err) {
    console.error(err)
  }

  async function loadArtworks() {
    const ids = [...new Set(state.sessions.map((s) => s.artworkId))].filter((id) => id && !state.artworks.has(id))
    const found = await Promise.all(ids.map((id) => getArtwork(id).catch(() => null)))
    found.forEach((a, i) => state.artworks.set(ids[i], a))
  }

  const inRange = (s) => sessionTime(s) >= RANGES[state.range].since()
  const sessionsOf = (uid) => state.sessions.filter((s) => s.studentUid === uid).sort((a, b) => sessionTime(b) - sessionTime(a))

  // ══ 1) 반 현황표 + 4) 반 요약 ══
  function renderTable() {
    const rows = state.students.map((st) => {
      const latest = sessionsOf(st.uid).find(inRange) ?? null
      return { st, s: latest }
    })
    const started = rows.filter((r) => r.s).length
    const doneCount = rows.filter((r) => r.s?.status === 'done').length

    viewBox.innerHTML = `
      <div class="toolbar">
        <div class="chips" role="group" aria-label="기간">
          ${Object.entries(RANGES)
            .map(([k, r]) => `<button type="button" class="chip" data-range="${k}" aria-pressed="${state.range === k}">${r.label}</button>`)
            .join('')}
        </div>
        <span class="live"><span class="live__dot" aria-hidden="true"></span>실시간</span>
        <span class="toolbar__spacer"></span>
        <span class="help">시작 ${started}명 · 완성 ${doneCount}명 / ${state.students.length}명</span>
      </div>

      <section class="section">
        <h3>반 현황표 <span class="sub">(${RANGES[state.range].label} 가장 최근 감상)</span></h3>
        ${
          state.students.length
            ? `<div class="table-wrap"><table class="table monitor-table">
                <thead><tr>
                  <th scope="col">번호(별명)</th><th scope="col">단계</th><th scope="col">표시</th>
                  <th scope="col">루미 대화</th><th scope="col">근거 문장<br><span class="sub">첫 → 완성</span></th>
                  <th scope="col">소요 시간</th><th scope="col"><span aria-hidden="true">⚠</span><span class="visually-hidden">주의</span></th>
                </tr></thead>
                <tbody>${rows.map(rowHtml).join('')}</tbody>
              </table></div>`
            : '<p class="placeholder-text">아직 학생이 없어요. [학생] 탭에서 만들어 주세요.</p>'
        }
      </section>

      <section class="section" aria-labelledby="summary-title">
        <h3 id="summary-title">반 요약 <span class="sub">(${RANGES[state.range].label})</span></h3>
        ${summaryHtml()}
      </section>`
  }

  function rowHtml({ st, s }) {
    const idx = stepIndex(s?.status ?? null)
    const ev = s ? evidence(s) : { first: null, final: null }
    const turns = s ? (s.turnCount?.first ?? 0) + (s.turnCount?.connect ? ` (+${s.turnCount.connect})` : '') : '—'
    const time = s ? `${formatDuration(elapsed(s))}${s.status !== 'done' ? ' <span class="sub">진행 중</span>' : ''}` : '—'
    return `<tr class="${s?.flagged || manyNonsense(s) ? 'is-flagged' : ''}">
      <td><button type="button" class="link-btn" data-student="${esc(st.uid)}">${st.number}번${st.nickname ? ` <span class="sub">${esc(st.nickname)}</span>` : ''}</button></td>
      <td><span class="stage stage--${idx}">${STEPS[idx].label}</span></td>
      <td class="num">${s ? notedMarks(s).length : '—'}</td>
      <td class="num">${turns}</td>
      <td class="num">${ev.first ?? '—'} → ${ev.final ?? '—'}</td>
      <td>${time}</td>
      <td class="num">${warnMark(s)}</td>
    </tr>`
  }

  // ── 반 요약
  function summaryHtml() {
    const list = state.sessions.filter(inRange)
    // 루미가 분류한 학생 반응 (예비 질문으로 답한 것은 분류가 아니므로 뺌)
    const counts = {}
    for (const s of list) {
      for (const m of s.chat ?? []) {
        if (m.role === 'lumi' && m.responseType && !m.fallback) counts[m.responseType] = (counts[m.responseType] ?? 0) + 1
      }
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0)
    const done = list.filter((s) => s.status === 'done' && s.metrics?.first && s.metrics?.final)
    const avg = (k) => (done.length ? done.reduce((a, s) => a + (s.metrics[k].evidenceSentences ?? 0), 0) / done.length : null)
    const a1 = avg('first')
    const a2 = avg('final')
    const fmt = (v) => (v == null ? '—' : v.toFixed(1))

    const needs = Object.entries(counts)
      .filter(([k]) => NEXT_QUESTION[k])
      .sort((a, b) => b[1] - a[1])[0]

    return `
      <div class="stat-row">
        <div class="stat"><p class="stat__label">평균 근거 문장 · 첫 감상</p><p class="stat__value">${fmt(a1)}</p></div>
        <div class="stat"><p class="stat__label">평균 근거 문장 · 완성 감상</p><p class="stat__value">${fmt(a2)}</p>
          ${a1 != null ? `<p class="stat__delta">${a2 - a1 >= 0 ? '▲' : '▼'} ${Math.abs(a2 - a1).toFixed(1)} (첫 감상보다)</p>` : ''}</div>
        <div class="stat"><p class="stat__label">완성한 감상</p><p class="stat__value">${done.length}</p><p class="stat__delta">평균 계산에 쓴 수</p></div>
      </div>
      <p class="help">근거 문장 수는 규칙으로 센 근사치예요(이유 표현 + 그림 속을 가리키는 말이 함께 있는 문장).</p>

      <h4 class="chart-title">학생 반응 유형 <span class="sub">(루미가 분류한 횟수, 모두 ${total}번)</span></h4>
      ${
        total
          ? `${barChartSvg(counts, total)}
             <details class="table-view"><summary>표로 보기</summary>
               <table class="table"><thead><tr><th scope="col">반응 유형</th><th scope="col">횟수</th><th scope="col">비율</th></tr></thead>
               <tbody>${Object.entries(counts)
                 .sort((a, b) => b[1] - a[1])
                 .map(([k, v]) => `<tr><td>${esc(RESPONSE_TYPES[k] ?? k)}</td><td class="num">${v}</td><td class="num">${Math.round((v / total) * 100)}%</td></tr>`)
                 .join('')}</tbody></table>
             </details>`
          : '<p class="placeholder-text">아직 루미가 분류한 반응이 없어요. (OpenAI 키가 없는 연습 모드에서는 분류하지 않아요)</p>'
      }

      <div class="hint-box">
        <p class="hint-box__title">💡 다음 차시에 많이 필요한 질문</p>
        <p>${needs ? esc(NEXT_QUESTION[needs[0]]) + ` <span class="sub">(${needs[1]}번)</span>` : '아직 힌트를 만들 만큼 반응이 모이지 않았어요.'}</p>
      </div>`
  }

  // 가로 막대 (한 계열, 한 색): 막대 굵기 20px, 끝만 4px 둥글게, 값은 막대 끝에
  function barChartSvg(counts, total) {
    const data = Object.entries(counts).sort((a, b) => b[1] - a[1])
    const labelW = 130
    const plotW = 420
    const valueW = 70
    const rowH = 32
    const barH = 20
    const max = Math.max(...data.map((d) => d[1]))
    const W = labelW + plotW + valueW
    const H = data.length * rowH + 8
    const bars = data
      .map(([k, v], i) => {
        const y = 4 + i * rowH
        const w = Math.max(4, (v / max) * plotW)
        const r = Math.min(4, w / 2)
        const x0 = labelW
        const by = y + (rowH - barH) / 2
        // 기준선 쪽은 각지고, 끝(오른쪽)만 둥글게
        const path = `M${x0},${by} H${x0 + w - r} Q${x0 + w},${by} ${x0 + w},${by + r} V${by + barH - r} Q${x0 + w},${by + barH} ${x0 + w - r},${by + barH} H${x0} Z`
        const pct = Math.round((v / total) * 100)
        const name = RESPONSE_TYPES[k] ?? k
        return `<g class="bar" tabindex="0" role="listitem" aria-label="${esc(name)} ${v}번, ${pct}%" data-tip="${esc(name)}: ${v}번 (${pct}%)">
          <rect class="bar__hit" x="0" y="${y}" width="${W}" height="${rowH}" />
          <text class="bar__label" x="${labelW - 10}" y="${y + rowH / 2}" text-anchor="end" dominant-baseline="central">${esc(name)}</text>
          <path class="bar__mark" d="${path}" />
          <text class="bar__value" x="${x0 + w + 8}" y="${y + rowH / 2}" dominant-baseline="central">${v}</text>
        </g>`
      })
      .join('')
    return `<div class="chart">
      <svg class="bar-chart" viewBox="0 0 ${W} ${H}" width="100%" role="list" aria-label="학생 반응 유형별 횟수">
        <line class="bar-chart__base" x1="${labelW}" y1="0" x2="${labelW}" y2="${H}" />
        ${bars}
      </svg>
      <div class="chart-tip" role="tooltip" hidden></div>
    </div>`
  }

  // 막대 위에 올리거나 초점을 두면 값 표시
  viewBox.addEventListener('pointerover', (e) => showTip(e.target.closest('.bar')))
  viewBox.addEventListener('pointerout', (e) => !e.relatedTarget?.closest?.('.bar') && hideTip())
  viewBox.addEventListener('focusin', (e) => showTip(e.target.closest('.bar')))
  viewBox.addEventListener('focusout', hideTip)
  function showTip(bar) {
    const tip = viewBox.querySelector('.chart-tip')
    if (!bar || !tip) return
    const chart = bar.closest('.chart').getBoundingClientRect()
    const mark = bar.querySelector('.bar__mark').getBoundingClientRect()
    tip.textContent = bar.dataset.tip
    tip.hidden = false
    tip.style.left = `${mark.right - chart.left + 12}px`
    tip.style.top = `${mark.top - chart.top - 6}px`
  }
  function hideTip() {
    const tip = viewBox.querySelector('.chart-tip')
    if (tip) tip.hidden = true
  }

  // ══ 2) 학생 상세 + 3) 타임라인 ══
  function renderDetail({ keepNote = false } = {}) {
    const st = state.students.find((x) => x.uid === state.detailUid)
    const list = sessionsOf(state.detailUid)
    const s = list.find((x) => x.id === state.detailSessionId) ?? list[0] ?? null
    state.detailSessionId = s?.id ?? null

    // 교사 메모를 쓰는 중에 실시간으로 다시 그려도 입력이 지워지지 않게
    const noteBox = viewBox.querySelector('[data-note-box]')
    const keep = keepNote && noteBox && noteBox.dataset.session === s?.id ? noteBox : null

    viewBox.innerHTML = `
      <div class="editor-head">
        <button type="button" class="btn btn--ghost" data-back>← 현황표로</button>
        <h3>${st ? `${st.number}번${st.nickname ? ` · ${esc(st.nickname)}` : ''}` : '학생'}</h3>
      </div>
      <section class="section">
        <h4>지난 감상 <span class="sub">(${list.length}번)</span></h4>
        ${
          list.length
            ? `<ol class="timeline">${list
                .map((x) => {
                  const a = state.artworks.get(x.artworkId)
                  return `<li><button type="button" class="timeline__item" data-session="${esc(x.id)}" aria-pressed="${x.id === s?.id}">
                    <span class="timeline__date">${formatDate(x.timing?.startedAt ?? x.updatedAt)}</span>
                    <span class="timeline__title">${a ? esc(a.title) : '그림'}</span>
                    <span class="stage stage--${stepIndex(x.status)}">${STEPS[stepIndex(x.status)].label}</span>
                    ${warnMark(x)}
                  </button></li>`
                })
                .join('')}</ol>`
            : '<p class="placeholder-text">아직 감상 기록이 없어요.</p>'
        }
      </section>
      ${s ? sessionDetailHtml(s) : ''}
      <div data-note-slot></div>`
    bindMarkedImages(viewBox)

    if (s) {
      const slot = viewBox.querySelector('[data-note-slot]')
      if (keep) slot.replaceWith(keep)
      else slot.outerHTML = noteHtml(s)
    }
  }

  function sessionDetailHtml(s) {
    const a = state.artworks.get(s.artworkId)
    const marks = sessionMarks(s)
    const ev = evidence(s)
    return `
      <div class="detail-grid">
        <section class="section">
          <h4>그림과 표시 <span class="sub">확대 ${s.zoomCount ?? 0}번 · 메모한 표시 ${notedMarks(s).length}개</span></h4>
          ${
            a
              ? `<figure class="mark-figure">
                   ${markedImageHtml({ src: sizedImage(a.imageUrl, 960), alt: a.title, marks, className: 'mark-stage', natural: true, loading: 'eager' })}
                   <figcaption>「${esc(a.title)}」 ${esc(a.artist)}</figcaption>
                 </figure>`
              : '<p class="placeholder-text">작품을 찾을 수 없어요(지워졌을 수 있어요).</p>'
          }
          ${marks.length ? `<ol class="mark-memos">${marks.map((m) => `<li>${esc(m.note || '(메모 없음)')} <span class="sub">${esc(m.place || '')}</span></li>`).join('')}</ol>` : ''}
        </section>

        <section class="section">
          <h4>루미 대화 <span class="sub">첫 감상 전 ${s.turnCount?.first ?? 0}번 · 물어보기 ${s.turnCount?.connect ?? 0}번</span></h4>
          ${chatHtml(s)}
        </section>
      </div>

      <section class="section">
        <h4>감상 <span class="sub">근거 문장 ${ev.first ?? '—'} → ${ev.final ?? '—'}</span></h4>
        <div class="essay-compare">
          <div><p class="field__label">첫 감상</p><div class="essay-box">${essayHtml(s.firstEssay)}</div></div>
          <div><p class="field__label">완성 감상 <span class="sub"><mark>새로 쓴 문장</mark></span></p>
            <div class="essay-box">${s.status === 'done' || s.finalEssay ? essayHtml(s.finalEssay, s.addedSentences ?? []) : '<p class="placeholder-text">아직 쓰지 않았어요.</p>'}</div></div>
        </div>
        ${
          s.revisions?.length
            ? `<p class="field__label">고쳐 쓰기 기록 (${s.revisions.length}번)</p>
               <ol class="revisions">${s.revisions
                 .map((r) => `<li><p class="sub">${formatDate(r.at)}${r.note ? ` · ${esc(r.note)}` : ''}</p><div class="essay-box">${essayHtml(r.text)}</div></li>`)
                 .join('')}</ol>`
            : ''
        }
      </section>

      <section class="section">
        <h4>단계별 소요 시간</h4>
        ${timingHtml(s)}
      </section>`
  }

  function essayHtml(text, added = []) {
    if (!text) return '<p class="placeholder-text">아직 쓰지 않았어요.</p>'
    const addedSet = new Set(added)
    return String(text)
      .split(/\n+/)
      .filter((l) => l.trim())
      .map((line) => {
        const parts = splitSentences(line)
        return `<p>${(parts.length ? parts : [line]).map((p) => (addedSet.has(p) ? `<mark>${esc(p)}</mark>` : esc(p))).join(' ')}</p>`
      })
      .join('')
  }

  function chatHtml(s) {
    const chat = s.chat ?? []
    if (!chat.length) return '<p class="placeholder-text">아직 대화가 없어요.</p>'
    const items = []
    let lastPhase = null
    chat.forEach((m, i) => {
      if (m.phase !== lastPhase) {
        items.push(`<li class="chat-phase">${m.phase === 'connect' ? '소개 글을 읽은 뒤 (물어보기)' : '첫 감상 전'}</li>`)
        lastPhase = m.phase
      }
      if (m.role === 'student') {
        // 이 학생 말을 루미가 어떻게 분류했는지 = 바로 다음 루미 말의 responseType
        const next = chat[i + 1]
        const type = next?.role === 'lumi' && !next.fallback ? next.responseType : null
        items.push(`<li class="t-msg t-msg--me ${m.flagged ? 'is-flagged' : ''}">
          <p>${esc(m.text)}</p>
          ${type ? `<span class="tag tag--${esc(type)}">${esc(RESPONSE_TYPES[type] ?? type)}</span>` : ''}
          ${m.flagged ? '<span class="tag tag--flag">⚠ 걸러짐</span>' : ''}
          ${m.nonsense ? '<span class="tag tag--muted">뜻 없는 말 · 횟수에 안 셈</span>' : ''}
        </li>`)
      } else {
        items.push(`<li class="t-msg t-msg--lumi">
          <p>🦉 ${esc(m.text)}</p>
          ${m.stage ? `<span class="tag">${esc(STAGE_LABELS[m.stage] ?? m.stage)}</span>` : ''}
          ${m.fallback ? fallbackTag(m) : ''}
        </li>`)
      }
    })
    return `<ol class="t-chat">${items.join('')}</ol>`
  }

  function timingHtml(s) {
    const t = s.timing ?? {}
    const seq = [
      ['① 고르기', t.startedAt, t.lookingAt],
      ['② 자세히 보기', t.lookingAt, t.chattingAt],
      ['③ 루미와 이야기', t.chattingAt, t.writingFirstAt],
      ['④ 첫 감상', t.writingFirstAt, t.readingAt],
      ['⑤ 소개 글', t.readingAt, t.writingFinalAt],
      ['⑥ 감상 완성', t.writingFinalAt, t.doneAt],
    ]
    const rows = seq
      .filter(([, a]) => ms(a))
      .map(([label, a, b]) => `<tr><td>${label}</td><td>${formatDuration((ms(b) ?? Date.now()) - ms(a))}${ms(b) ? '' : ' <span class="sub">진행 중</span>'}</td></tr>`)
      .join('')
    return `<table class="table timing-table"><tbody>${rows}
      <tr><td>소개 글 읽은 시간</td><td>${s.introReadMs ? formatDuration(s.introReadMs) : '—'}</td></tr>
      <tr><td><b>전체</b></td><td><b>${formatDuration(elapsed(s))}</b></td></tr>
    </tbody></table>`
  }

  function noteHtml(s) {
    return `<section class="section" data-note-box data-session="${esc(s.id)}">
      <label class="field__label" for="teacher-note">교사 메모 <span class="sub">(학생 화면에는 안 보여요)</span></label>
      <textarea id="teacher-note" class="note-input" rows="3" maxlength="1000">${esc(s.teacherNote ?? '')}</textarea>
      <div class="row"><button type="button" class="btn btn--primary" data-save-note>메모 저장</button><span class="help" data-note-status></span></div>
    </section>`
  }

  // ══ 이벤트 ══
  viewBox.addEventListener('click', async (e) => {
    const range = e.target.closest('[data-range]')
    if (range) {
      state.range = range.dataset.range
      return renderTable()
    }
    const student = e.target.closest('[data-student]')
    if (student) {
      state.view = 'detail'
      state.detailUid = student.dataset.student
      state.detailSessionId = sessionsOf(state.detailUid).find(inRange)?.id ?? null
      renderDetail()
      viewBox.querySelector('h3')?.scrollIntoView({ block: 'start' })
      return
    }
    if (e.target.closest('[data-back]')) {
      state.view = 'table'
      return renderTable()
    }
    const sess = e.target.closest('[data-session]')
    if (sess && sess.classList.contains('timeline__item')) {
      state.detailSessionId = sess.dataset.session
      return renderDetail()
    }
    if (e.target.closest('[data-save-note]')) {
      const box = viewBox.querySelector('[data-note-box]')
      const status = box.querySelector('[data-note-status]')
      const btn = e.target.closest('[data-save-note]')
      btn.disabled = true
      status.textContent = '저장 중…'
      try {
        await setTeacherNote(box.dataset.session, box.querySelector('textarea').value.trim())
        status.textContent = '저장했어요 ✓'
      } catch (err) {
        console.error(err)
        status.textContent = '저장하지 못했어요. 다시 눌러 주세요.'
      } finally {
        btn.disabled = false
      }
    }
  })

  // ══ 실시간 구독 ══
  viewBox.innerHTML = '<p class="placeholder-text">불러오는 중이에요…</p>'
  unwatch = watchClassSessions(
    cls.classCode,
    async (sessions) => {
      state.sessions = sessions
      await loadArtworks()
      if (!panel.isConnected) return
      if (state.view === 'detail') renderDetail({ keepNote: true })
      else renderTable()
    },
    (err) => {
      viewBox.innerHTML = `<p class="form-error">기록을 불러오지 못했어요. ${
        err?.code === 'permission-denied' ? 'Firestore 보안 규칙을 최신으로 게시했는지 확인해 주세요.' : '인터넷 연결을 확인해 주세요.'
      }</p>`
    },
  )
}

/** 탭을 떠날 때 실시간 구독 멈추기 */
export function stop() {
  unwatch?.()
  unwatch = null
}
