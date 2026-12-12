// ③ 루미와 이야기
// - 대화는 /api/lumi-chat (phase "first"). 대화 시작은 ② 자세히 보기에서 메모를 적은 표시가 3개 이상일 때 함
// - 학생 말이 minTurns(기본 3) 이상이면 "첫 감상 쓰러 가기" 버튼이 눌러짐, 루미가 준비됨(readyToWrite)이라 하면 반짝임
// - maxTurns(기본 7)가 되면(done) 루미가 마무리하고 입력을 닫은 뒤 첫 감상으로 안내
// - 자주 쓰는 말 버튼은 바로 보내고, 표시 메모 버튼은 입력창 커서 위치에 넣음
import { createLumiChat, renderChatItems } from '../components/lumiChat.js'
import { sessionMarks, noteMarks } from '../lib/marks.js'

export { renderChatItems }

export function mount(ctx) {
  const { activity, cls } = ctx
  const { minTurns, maxTurns } = { minTurns: 3, maxTurns: 7, ...cls.lumi }
  const marked = noteMarks(sessionMarks(ctx.session))

  activity.classList.add('activity--chat')
  activity.innerHTML = `
    <div class="chat-head">
      <h2 tabindex="-1">③ 루미와 이야기</h2>
      <p class="chat-count"></p>
    </div>
    <div class="chat-box" data-chat></div>
    <div class="activity__actions">
      <p class="hint" data-hint aria-live="polite"></p>
      <button type="button" class="btn btn--primary btn--block go-write" data-go disabled>첫 감상 쓰러 가기 →</button>
    </div>`

  const count = activity.querySelector('.chat-count')
  const hint = activity.querySelector('[data-hint]')
  const goBtn = activity.querySelector('[data-go]')
  let announcedEnd = false

  const chatBox = createLumiChat(activity.querySelector('[data-chat]'), ctx, {
    phase: 'first',
    maxTurns,
    quick: [
      { say: '잘 모르겠어', icon: '🤔' },
      { say: '다시 볼게', icon: '👀' },
    ],
    inserts: marked.map((m) => ({ text: m.note, label: `✏️ ${m.note}` })),
    onChange: ({ turn, ended, busy }) => {
      count.textContent = `나눈 말 ${turn} / ${maxTurns}`
      goBtn.disabled = busy || turn < minTurns
      goBtn.classList.toggle('is-glowing', !!ctx.session.readyToWrite && turn >= minTurns)
      hint.textContent =
        turn < minTurns
          ? `루미와 ${minTurns - turn}번 더 이야기하면 버튼이 눌러져요.`
          : ended
            ? '루미와 이야기를 마쳤어요. 이제 첫 감상을 써 볼 시간이에요!'
            : ctx.session.readyToWrite
              ? '생각이 잘 모였어요. 첫 감상을 써 볼까요?'
              : ''
      // 마지막 대화가 끝나면 버튼으로 안내 (한 번만)
      if (ended && !busy && !announcedEnd) {
        announcedEnd = true
        goBtn.focus()
      }
    },
  })

  // 서버 함수가 대화 기록을 저장하면 onSnapshot으로 바로 다시 그림
  ctx.onSessionUpdate = () => chatBox.update()

  goBtn.addEventListener('click', () => {
    if (goBtn.disabled) return
    goBtn.disabled = true
    // 넘어가지 못했으면(인터넷 끊김) 다시 누를 수 있게
    ctx.advance('writingFirst').finally(() => {
      if (goBtn.isConnected) goBtn.disabled = false
    })
  })
}
