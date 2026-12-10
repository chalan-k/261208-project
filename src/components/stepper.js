// 상단 단계 표시줄: 지금 단계 강조, 지난 단계는 '끝냄' 표시

export function setStep(nav, current) {
  nav.querySelectorAll('.step').forEach((li, i) => {
    const n = i + 1
    li.classList.toggle('step--done', n < current)
    if (n === current) li.setAttribute('aria-current', 'step')
    else li.removeAttribute('aria-current')
  })
}
