// ④ 첫 감상 쓰기의 [💬 루미와 나눈 이야기 불러오기] 작은 창
// - 루미 대화(phase 'first') 중 학생이 쓴 말만 체크 상자로. 바로 앞 루미 질문은 회색 작은 글씨로 위에
// - 아래쪽 "내가 표시한 것": 메모를 적은 표시(33번)
// - [넣기] → 고른 말을 대화 순서대로 한 문장씩 이어 붙인 글을 돌려줌 (넣는 일은 부르는 쪽에서)
import { esc } from '../lib/dom.js'
import { sessionMarks, noteMarks } from '../lib/marks.js'

/** 문장 끝 부호가 없으면 마침표를 붙여 한 문장으로 */
export const asSentence = (text) => {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim()
  return !t || /[.!?…~。]$/.test(t) ? t : `${t}.`
}

/** 대화에서 학생 말과 그 앞 루미 질문 */
export function studentLines(chat) {
  const lines = []
  let question = ''
  for (const m of chat ?? []) {
    if (m.phase !== 'first' || !String(m.text ?? '').trim()) continue
    if (m.role === 'lumi') question = m.text
    else {
      lines.push({ text: String(m.text).trim(), question })
      question = ''
    }
  }
  return lines
}

/**
 * 창 열기
 * @returns {Promise<null | { text, chatCount, markCount }>} 닫으면 null
 */
export function openImportBox(session) {
  const lines = studentLines(session.chat)
  const marks = noteMarks(sessionMarks(session))
  const circled = (n) => String.fromCharCode(0x2460 + n - 1)

  const d = document.createElement('dialog')
  d.className = 'confirm-box import-box'
  d.setAttribute('aria-labelledby', 'import-box-title')
  d.innerHTML = `
    <form method="dialog">
      <p class="confirm-box__q" id="import-box-title">글에 넣을 말을 골라 보세요</p>
      <div class="import-box__list">
        <p class="import-box__group">루미와 나눈 이야기 <span class="sub">(내가 쓴 말)</span></p>
        ${
          lines.length
            ? `<ul>${lines
                .map(
                  (l, i) => `<li><label class="import-item">
                    <input type="checkbox" data-kind="chat" data-i="${i}">
                    <span class="import-item__body">
                      ${l.question ? `<span class="import-item__q">루미: ${esc(l.question)}</span>` : ''}
                      <span class="import-item__a">${esc(l.text)}</span>
                    </span>
                  </label></li>`,
                )
                .join('')}</ul>`
            : '<p class="sub">루미에게 한 말이 없어요.</p>'
        }
        <p class="import-box__group">내가 표시한 것</p>
        ${
          marks.length
            ? `<ul>${marks
                .map(
                  (m, i) => `<li><label class="import-item">
                    <input type="checkbox" data-kind="mark" data-i="${i}">
                    <span class="import-item__body">
                      <span class="import-item__q">${circled(i + 1)} ${esc(m.place ?? '')}</span>
                      <span class="import-item__a">${esc(String(m.note).trim())}</span>
                    </span>
                  </label></li>`,
                )
                .join('')}</ul>`
            : '<p class="sub">메모를 적은 표시가 없어요.</p>'
        }
      </div>
      <p class="form-error" data-import-error hidden>넣을 말을 하나 이상 골라 주세요.</p>
      <div class="confirm-box__actions">
        <button type="submit" class="nbtn" value="cancel">닫기</button>
        <button type="button" class="nbtn nbtn--dark" data-import-ok>넣기</button>
      </div>
    </form>`
  document.body.append(d)
  const back = document.activeElement

  return new Promise((resolve) => {
    let result = null
    d.querySelector('[data-import-ok]').addEventListener('click', () => {
      const picked = [...d.querySelectorAll('input:checked')]
      if (!picked.length) {
        d.querySelector('[data-import-error]').hidden = false
        return
      }
      // 화면 순서대로 (대화 먼저, 그다음 표시)
      const texts = picked.map((c) => (c.dataset.kind === 'chat' ? lines[c.dataset.i].text : marks[c.dataset.i].note))
      result = {
        text: texts.map(asSentence).filter(Boolean).join(' '),
        chatCount: picked.filter((c) => c.dataset.kind === 'chat').length,
        markCount: picked.filter((c) => c.dataset.kind === 'mark').length,
      }
      d.close('ok')
    })
    d.addEventListener('change', () => (d.querySelector('[data-import-error]').hidden = true))
    d.addEventListener('close', () => {
      d.remove()
      if (!result && back instanceof HTMLElement && back.isConnected) back.focus()
      resolve(result)
    })
    d.showModal()
    ;(d.querySelector('input') ?? d.querySelector('.nbtn')).focus()
  })
}
