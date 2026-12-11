// 학생 화면의 작품 설명 (⑤ 소개 글, ⑥ 다시 보기가 함께 씀)
// - 맨 위 글 한 덩어리(lead)
// - 질문 버튼(회색 테두리 상자): 누르면 답이 아래로 펼쳐지고 오른쪽 + → −. 다시 누르면 접힘. 키보드(Tab, Enter/Space)
// - [[낱말]] → 점선 밑줄 단추. 누르면(터치도) 작은 말풍선으로 뜻. 다시 누르거나 바깥을 누르거나 Esc면 닫힘
// 설명 모양: src/lib/description.js
import { richText } from '../lib/description.js'

let uid = 0

/** @returns string HTML */
export function descriptionHtml(desc) {
  const id = `desc-${++uid}`
  const terms = desc.terms ?? []
  const para = (text) =>
    String(text ?? '')
      .split(/\n+/)
      .filter((p) => p.trim())
      .map((p) => `<p>${richText(p, terms)}</p>`)
      .join('')
  return `
    <div class="desc" data-desc>
      <div class="desc__lead">${para(desc.lead)}</div>
      ${
        desc.qa?.length
          ? `<ul class="desc__qa">
              ${desc.qa
                .map(
                  (x, i) => `<li class="qa">
                    <button type="button" class="qa__q" aria-expanded="false" aria-controls="${id}-a${i}" id="${id}-q${i}">
                      <span class="qa__text">${richText(x.q, [])}</span><span class="qa__sign" aria-hidden="true">+</span>
                    </button>
                    <div class="qa__a" id="${id}-a${i}" role="region" aria-labelledby="${id}-q${i}" hidden>${para(x.a)}</div>
                  </li>`,
                )
                .join('')}
            </ul>`
          : ''
      }
      <div class="term-pop" data-term-pop role="tooltip" hidden></div>
    </div>`
}

/** 질문 펼치기·낱말 말풍선 연결. @returns 정리 함수 */
export function bindDescription(root, desc) {
  const box = root.querySelector('[data-desc]')
  if (!box) return () => {}
  const pop = box.querySelector('[data-term-pop]')
  const meaning = new Map((desc.terms ?? []).map((t) => [t.word, t.meaning]))
  let openTerm = null

  function closeTerm() {
    if (!openTerm) return
    openTerm.setAttribute('aria-expanded', 'false')
    openTerm.removeAttribute('aria-describedby')
    openTerm = null
    pop.hidden = true
  }
  function showTerm(btn) {
    if (openTerm === btn) return closeTerm()
    closeTerm()
    openTerm = btn
    pop.innerHTML = `<b>${btn.textContent}</b> ${meaning.get(btn.dataset.term) ?? ''}`
    pop.id = `${btn.closest('[data-desc]').querySelector('.qa__q')?.id ?? 'desc'}-pop`
    btn.setAttribute('aria-expanded', 'true')
    btn.setAttribute('aria-describedby', pop.id)
    pop.hidden = false
    // 낱말 바로 아래(공간이 없으면 위)에, 상자 안에서
    const b = btn.getBoundingClientRect()
    const r = box.getBoundingClientRect()
    const w = pop.offsetWidth
    const left = Math.min(r.width - w, Math.max(0, b.left - r.left + b.width / 2 - w / 2))
    const below = b.bottom - r.top + 6
    pop.style.left = `${left}px`
    pop.style.top = `${b.bottom + pop.offsetHeight + 12 > window.innerHeight ? b.top - r.top - pop.offsetHeight - 6 : below}px`
  }

  const onClick = (e) => {
    const term = e.target.closest('.term')
    if (term && box.contains(term)) {
      e.stopPropagation()
      return showTerm(term)
    }
    const q = e.target.closest('.qa__q')
    if (q && box.contains(q)) {
      const open = q.getAttribute('aria-expanded') !== 'true'
      q.setAttribute('aria-expanded', String(open))
      q.querySelector('.qa__sign').textContent = open ? '−' : '+'
      box.querySelector(`#${q.getAttribute('aria-controls')}`).hidden = !open
      closeTerm()
      return
    }
    if (!pop.contains(e.target)) closeTerm()
  }
  const onKey = (e) => {
    if (!box.isConnected) return cleanup() // 화면이 바뀌어 상자가 없어졌으면 스스로 정리
    if (e.key === 'Escape' && openTerm) {
      const t = openTerm
      closeTerm()
      t.focus()
    }
  }
  const onOutside = (e) => {
    if (!box.isConnected) return cleanup()
    if (openTerm && !box.contains(e.target)) closeTerm()
  }
  box.addEventListener('click', onClick)
  document.addEventListener('keydown', onKey)
  document.addEventListener('pointerdown', onOutside)
  const scroller = box.closest('.read-scroll, .recap__body')
  scroller?.addEventListener('scroll', closeTerm, { passive: true })
  function cleanup() {
    box.removeEventListener('click', onClick)
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('pointerdown', onOutside)
    scroller?.removeEventListener('scroll', closeTerm)
  }
  return cleanup
}
