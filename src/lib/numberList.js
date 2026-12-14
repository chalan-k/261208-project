// 학생 번호 목록 읽기·쓰기 — [반 설정] 새 반 만들기의 "번호 직접 쓰기", [학생] 탭의 [+ 학생 추가]가 함께 씀
// "1-20, 51-55, 60" → [1..20, 51..55, 60]. 쉼표(또는 띄어쓰기)로 나누고, 붙은 번호는 1-20처럼 빼기표(~도 됨)
// 번호는 1~99 (서버 netlify/lib/pin.mjs MAX_NUMBER와 같음, 서버가 다시 검사)

export const MIN_NUMBER = 1
export const MAX_NUMBER = 99

// 숫자 끝 글자 받침: 0 영 1 일 3 삼 6 육 7 칠 8 팔 → 받침 있음, 2 이 4 사 5 오 9 구 → 없음
const BATCHIM = new Set(['0', '1', '3', '6', '7', '8'])
/** '5-2' + 은/는 → "'5-2'는" (끝이 숫자가 아니면 "은(는)") */
export function withJosa(word, [withB, withoutB]) {
  const last = String(word).trim().slice(-1)
  if (!/\d/.test(last)) return `'${word}'${withB}(${withoutB})`
  return `'${word}'${BATCHIM.has(last) ? withB : withoutB}`
}

/**
 * @returns {{ numbers: number[], problems: string[] }} numbers는 작은 순, problems가 있으면 만들기를 막음
 */
export function parseNumberList(text) {
  const parts = String(text ?? '')
    .split(/[,，\s]+/)
    .map((p) => p.trim())
    .filter(Boolean)
  const problems = []
  const seen = new Set()
  const dup = new Set()
  const add = (n) => (seen.has(n) ? dup.add(n) : seen.add(n))
  const inRange = (n) => n >= MIN_NUMBER && n <= MAX_NUMBER
  for (const part of parts) {
    const range = part.match(/^(\d+)[-~](\d+)$/)
    if (range) {
      const a = Number(range[1])
      const b = Number(range[2])
      if (a > b) problems.push(`${withJosa(part, ['은', '는'])} 앞 번호가 더 커요.`)
      else if (!inRange(a) || !inRange(b)) problems.push(`${withJosa(part, ['은', '는'])} 번호 범위(1~${MAX_NUMBER}번) 밖이에요.`)
      else for (let n = a; n <= b; n++) add(n)
    } else if (/^\d+$/.test(part)) {
      const n = Number(part)
      if (!inRange(n)) problems.push(`${withJosa(part, ['은', '는'])} 번호 범위(1~${MAX_NUMBER}번) 밖이에요.`)
      else add(n)
    } else {
      problems.push(`${withJosa(part, ['은', '는'])} 번호로 읽을 수 없어요. 1-20, 51처럼 써 주세요.`)
    }
  }
  if (dup.size) problems.push(`${spans([...dup].sort((x, y) => x - y))}번이 두 번 들어 있어요.`)
  if (!parts.length) problems.push('번호를 넣어 주세요.')
  return { numbers: [...seen].sort((x, y) => x - y), problems }
}

/** 시작 번호 + 인원 → { numbers, problems } (간단히 쓰기) */
export function rangeNumbers(start, count) {
  const s = Number(start)
  const c = Number(count)
  if (!Number.isInteger(s) || !Number.isInteger(c) || c < 1) return { numbers: [], problems: ['시작 번호와 인원을 넣어 주세요.'] }
  const end = s + c - 1
  if (s < MIN_NUMBER || end > MAX_NUMBER) return { numbers: [], problems: [`${s}번부터 ${c}명이면 ${end}번까지라 번호 범위(1~${MAX_NUMBER}번)를 넘어요.`] }
  return { numbers: Array.from({ length: c }, (_, i) => s + i), problems: [] }
}

/** [1,2,3,5,51,52] → "1~3, 5, 51~52" */
export function spans(numbers, sep = ', ') {
  const out = []
  for (let i = 0; i < numbers.length; i++) {
    let j = i
    while (j + 1 < numbers.length && numbers[j + 1] === numbers[j] + 1) j++
    out.push(i === j ? `${numbers[i]}` : `${numbers[i]}~${numbers[j]}`)
    i = j
  }
  return out.join(sep)
}
