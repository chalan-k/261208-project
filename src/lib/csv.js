// CSV 만들기 (엑셀에서 바로 열 수 있게)
// - 모든 칸을 큰따옴표로 감싸고, 칸 안의 큰따옴표는 두 번("")으로 → 줄바꿈·쉼표가 있어도 칸이 깨지지 않음
// - 줄 끝은 CRLF (엑셀 기본)
// - 맨 앞에 UTF-8 BOM(﻿) → 엑셀에서 한글이 깨지지 않음
// - 칸이 = + - @ (또는 탭·CR)로 시작하면 앞에 ' 를 붙임 → 엑셀이 학생 글을 수식으로 실행하지 않게 (CSV 수식 주입 방지)

const FORMULA_START = /^[=+\-@\t\r]/

export function csvCell(value) {
  if (value == null) return '""'
  let text = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : JSON.stringify(value)
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

/** @param header 열 이름 배열, @param rows 값 배열의 배열 → BOM이 붙은 CSV 문자열 */
export function toCsv(header, rows) {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(','))
  return '﻿' + lines.join('\r\n') + '\r\n'
}

/** 브라우저에서 파일로 내려받기 */
export function downloadCsv(filename, csvText) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
