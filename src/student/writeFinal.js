// ⑥ 감상 더해 쓰기 (마무리)
// - 글 칸이 비어 있으면 첫 감상을 미리 넣어 두고 "첫 감상을 불러왔어요. 이어서 더 써 보세요." (결정사항 27)
//   커서는 글 맨 끝. 학생이 자유롭게 고치고 더해 씀 → finalEssay = 글 칸 전체
// - [첫 감상 다시 불러오기]: 빈 칸이면 바로, 쓴 글이 있으면 묻고 맨 끝에 붙임(덮어쓰지 않음). importedFirst = true
// - 첫 감상과 똑같이 두고(새 문장 없음) [감상문 완성]을 누르면 한 번 더 써 보기를 권함 (그래도 마칠 수 있음)
// - 첫 감상(firstEssay)은 따로 그대로 저장되어 있음 (④에서 저장 뒤 고칠 수 없음)
// - 완성할 때 첫 감상/완성 감상 지표와 추가된 문장을 계산해 저장
// - (선택) 루미에게 물어보기: /api/lumi-chat phase "connect", 최대 connectTurns(기본 3)번
import { esc, paragraphs } from '../lib/dom.js'
import { computeMetrics, addedSentences } from '../lib/metrics.js'
import { sessionMarks } from '../lib/marks.js'
import { askConfirm } from '../components/confirm.js'
import { createLumiChat } from '../components/lumiChat.js'
import { lumiStart } from '../lib/lumi.js'
import { introFor } from './readIntro.js'
import { descriptionHtml, bindDescription } from '../components/descriptionView.js'

const MIN_LENGTH = 5
const IMPORTED_MSG = '첫 감상을 불러왔어요. 이어서 더 써 보세요.'

export function mount(ctx) {
  const { activity, session, artwork } = ctx
  const first = session.firstEssay ?? ''
  const intro = introFor(artwork, session.gradeLevel ?? 4)

  activity.classList.add('activity--write')
  activity.innerHTML = `
    <h2 tabindex="-1">⑥ 감상 더해 쓰기</h2>
    <p class="guide">💡 알게 된 내용을 그림의 어디에서 확인할 수 있을까?</p>
    ${
      intro
        ? `<details class="recap">
             <summary>📖 작품 설명 다시 보기</summary>
             <div class="recap__body">${descriptionHtml(intro)}</div>
           </details>`
        : ''
    }
    <details class="recap first-essay-recap">
      <summary>🔒 내 첫 감상 보기 (처음 쓴 그대로 남아 있어요)</summary>
      <div class="recap__body first-essay__text">${paragraphs(first)}</div>
    </details>
    <div class="essay-head">
      <label for="final-essay" class="essay-label">나의 감상 글</label>
      <button type="button" class="chip" data-reimport>📄 첫 감상 다시 불러오기</button>
    </div>
    <p class="notice" data-imported-msg aria-live="polite" hidden>${IMPORTED_MSG}</p>
    <textarea id="final-essay" class="essay" placeholder="소개 글에서 알게 된 내용과, 그것을 확인할 수 있는 그림 속 부분을 더해 써 보세요.">${esc(session.finalEssay ?? '')}</textarea>
    <div class="activity__actions activity__actions--row">
      <span class="char-count" aria-live="polite"></span>
      <span class="row">
        <button type="button" class="btn btn--secondary" data-ask aria-expanded="false" aria-controls="ask-lumi"></button>
        <button type="button" class="btn btn--primary" data-done>감상문 완성</button>
      </span>
    </div>
    <div class="confirm-host" hidden></div>

    <section class="ask-lumi" id="ask-lumi" aria-labelledby="ask-lumi-title" hidden>
      <div class="ask-lumi__head">
        <h3 id="ask-lumi-title" tabindex="-1">🦉 루미에게 물어보기 <span class="sub" data-ask-count></span></h3>
        <button type="button" class="btn btn--ghost" data-ask-close>닫고 계속 쓰기</button>
      </div>
      <p class="ask-lumi__lead">알게 된 내용과 그림 속 근거를 잇는 데 루미가 질문으로 도와줘요.</p>
      <div class="chat-box" data-ask-chat></div>
    </section>`

  const essay = activity.querySelector('#final-essay')
  const importedMsg = activity.querySelector('[data-imported-msg]')
  const charCount = activity.querySelector('.char-count')
  const confirmHost = activity.querySelector('.confirm-host')

  // ── 루미에게 물어보기 (phase "connect", 반 설정 connectTurns번까지, 기본 3)
  const connectTurns = { connectTurns: 3, ...ctx.cls.lumi }.connectTurns
  const askBtn = activity.querySelector('[data-ask]')
  const askPanel = activity.querySelector('#ask-lumi')
  const askCount = activity.querySelector('[data-ask-count]')
  let askChat = null

  function updateAskButton() {
    const used = ctx.session.turnCount?.connect ?? 0
    const left = Math.max(0, connectTurns - used)
    askBtn.textContent = left > 0 ? `🦉 루미에게 물어보기 (${left}번)` : '🦉 루미와 나눈 이야기'
    askCount.textContent = `(${Math.min(used, connectTurns)} / ${connectTurns})`
  }

  async function openAsk() {
    askPanel.hidden = false
    askBtn.setAttribute('aria-expanded', 'true')
    if (!askChat) {
      // 처음 열 때 서버에 대화 시작 (이미 시작했으면 서버가 그대로 돌려줌). 실패해도 화면에는 첫 질문이 보임
      if (!(ctx.session.chat ?? []).some((m) => m.phase === 'connect')) {
        ctx.setBusy?.(true)
        try {
          await lumiStart(ctx.session.id, 'connect')
          await ctx.reloadSession()
        } catch (err) {
          console.error(err)
        } finally {
          ctx.setBusy?.(false)
        }
      }
      askChat = createLumiChat(activity.querySelector('[data-ask-chat]'), ctx, {
        phase: 'connect',
        maxTurns: connectTurns,
        opening: '소개 글을 읽어 봤구나! 알게 된 내용을 그림의 어디에서 확인할 수 있을까?',
        placeholder: '알게 된 내용이나 궁금한 점을 루미에게 말해 보세요',
        onChange: updateAskButton,
      })
    }
    askChat.update()
    askChat.focus()
  }

  function closeAsk() {
    askPanel.hidden = true
    askBtn.setAttribute('aria-expanded', 'false')
    essay.focus()
  }

  askBtn.addEventListener('click', () => (askPanel.hidden ? openAsk() : closeAsk()))
  activity.querySelector('[data-ask-close]').addEventListener('click', closeAsk)
  askPanel.addEventListener('keydown', (e) => e.key === 'Escape' && closeAsk())
  ctx.onSessionUpdate = () => {
    askChat?.update()
    updateAskButton()
  }
  updateAskButton()

  const updateCount = () => {
    const n = addedSentences(first, essay.value).length
    charCount.textContent = `${essay.value.trim().length}자 · 새로 더한 문장 ${n}개`
  }
  const cursorToEnd = () => {
    essay.setSelectionRange(essay.value.length, essay.value.length)
    essay.scrollTop = essay.scrollHeight
  }

  essay.addEventListener('input', () => {
    ctx.save({ finalEssay: essay.value })
    updateCount()
  })

  // 글 칸이 비어 있으면 첫 감상을 미리 넣어 둠 (커서는 맨 끝)
  if (!essay.value.trim() && first.trim()) {
    essay.value = first
    importedMsg.hidden = false
    ctx.save({ finalEssay: first, importedFirst: true })
    cursorToEnd()
  } else if (ctx.session.importedFirst && essay.value.startsWith(first)) {
    importedMsg.hidden = false
  }

  async function reimportFirst() {
    if (!first.trim()) return
    if (essay.value.trim()) {
      const ok = await askConfirm(confirmHost, { message: '지금 쓴 글 뒤에 첫 감상을 붙일까요?', yes: '붙일래요', no: '아니요' })
      if (!ok) return
      essay.value = `${essay.value.replace(/\s+$/, '')}\n${first}`
    } else essay.value = first
    importedMsg.hidden = false
    ctx.save({ finalEssay: essay.value, importedFirst: true })
    updateCount()
    essay.focus()
    cursorToEnd()
  }

  let nudged = false // "한 문장이라도 더 써 볼까요?"는 한 번만
  activity.addEventListener('click', async (e) => {
    if (e.target.closest('[data-reimport]')) return reimportFirst()
    if (!e.target.closest('[data-done]')) return
    const text = essay.value.trim()
    if (text.length < MIN_LENGTH) {
      ctx.notify('감상을 조금 더 써 볼까요?')
      essay.focus()
      return
    }
    let ok
    if (!nudged && addedSentences(first, text).length === 0) {
      // 첫 감상과 똑같이 두고 아무것도 더하지 않음 → 한 번 권하기 (그래도 마칠 수 있음)
      nudged = true
      const more = await askConfirm(confirmHost, {
        message: '한 문장이라도 더 써 볼까요? 소개 글에서 알게 된 것이나 새로 든 생각을 더해 보세요.',
        yes: '더 써 볼래요',
        no: '이대로 마칠래요',
      })
      if (more) {
        essay.focus()
        cursorToEnd()
        return
      }
      ok = true
    } else {
      ok = await askConfirm(confirmHost, {
        message: '감상문을 완성할까요? 완성하면 고칠 수 없어요.',
        yes: '완성할래요',
        no: '더 쓸래요',
      })
    }
    if (!ok) return

    const finalEssay = text
    const marks = sessionMarks(ctx.session)
    ctx.advance('done', {
      finalEssay,
      addedSentences: addedSentences(first, finalEssay),
      metrics: {
        first: computeMetrics(first, marks),
        final: computeMetrics(finalEssay, marks),
      },
    })
  })

  if (intro) bindDescription(activity, intro)
  updateCount()
}
