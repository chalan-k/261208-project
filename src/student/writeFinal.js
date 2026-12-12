// ⑥ 감상 더해 쓰기
// - 첫 감상은 회색 바탕으로 고정(고칠 수 없음), 그 아래 흰 칸에 이어 쓰기 (결정사항 3)
// - finalEssay = 첫 감상 + 줄바꿈 + 새로 쓴 부분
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

const MIN_ADDED = 5

export const composeFinal = (first, added) => (added ? `${first}\n${added}` : first)

/** 저장된 finalEssay에서 새로 쓴 부분만 꺼내기 */
export function addedPart(first, finalEssay = '') {
  return finalEssay.startsWith(first) ? finalEssay.slice(first.length).replace(/^\n/, '') : ''
}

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
    <section class="first-essay" aria-labelledby="first-essay-label">
      <p class="first-essay__label" id="first-essay-label">🔒 내 첫 감상 (고칠 수 없어요)</p>
      <div class="first-essay__text">${paragraphs(first)}</div>
    </section>
    <label for="added-essay" class="essay-label">이어서 쓰기</label>
    <textarea id="added-essay" class="essay" placeholder="소개 글에서 알게 된 내용과, 그것을 확인할 수 있는 그림 속 부분을 이어서 써 보세요.">${esc(addedPart(first, session.finalEssay))}</textarea>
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

  const essay = activity.querySelector('#added-essay')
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

  const updateCount = () => (charCount.textContent = `더 쓴 글 ${essay.value.trim().length}자`)

  essay.addEventListener('input', () => {
    ctx.save({ finalEssay: composeFinal(first, essay.value) })
    updateCount()
  })

  activity.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-done]')) return
    const added = essay.value.trim()
    if (added.length < MIN_ADDED) {
      ctx.notify('알게 된 내용을 한 문장 이상 더 써 볼까요?')
      essay.focus()
      return
    }
    const ok = await askConfirm(confirmHost, {
      message: '감상문을 완성할까요? 완성하면 고칠 수 없어요.',
      yes: '완성할래요',
      no: '더 쓸래요',
    })
    if (!ok) return

    const finalEssay = composeFinal(first, added)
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
