// 화면 도우미

/** 학생이 쓴 글을 HTML에 넣을 때 꼭 사용 */
export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** 줄바꿈을 살려 문단으로 */
export function paragraphs(text) {
  return String(text ?? '')
    .split(/\n+/)
    .filter((line) => line.trim())
    .map((line) => `<p>${esc(line)}</p>`)
    .join('')
}

/** 입력칸의 커서 위치에 글 넣기. 넣은 글 안의 '○○'가 있으면 그 부분을 선택해 바로 고쳐 쓸 수 있게 */
export function insertAtCursor(field, text) {
  const start = field.selectionStart ?? field.value.length
  const end = field.selectionEnd ?? start
  const before = field.value.slice(0, start)
  const needsSpace = before && !/\s$/.test(before) ? ' ' : ''
  const insert = needsSpace + text
  field.setRangeText(insert, start, end, 'end')
  const mark = insert.indexOf('○○')
  if (mark >= 0) field.setSelectionRange(start + mark, start + mark + 2)
  field.focus()
  field.dispatchEvent(new Event('input', { bubbles: true }))
}
