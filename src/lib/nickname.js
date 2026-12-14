// 별명·선생님 메모 이름 모양 검사 (화면용). 최종 검사(같은 반 중복·금칙어·Moderation·하루 3번)는 서버 netlify/lib/nickname.mjs
export const NICK_MAX = 10
export const LABEL_MAX = 10
export const NICK_DAILY_LIMIT = 3

/** 앞뒤 공백 지우고 가운데 공백은 하나로 */
export const cleanName = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')

/** 별명 모양 검사 (서버와 같은 규칙). 문제 없으면 null */
export function nicknameProblem(nick) {
  if (!nick) return '별명을 써 주세요.'
  if ([...nick].length > NICK_MAX) return `별명은 ${NICK_MAX}자까지 쓸 수 있어요.`
  if (!/^[\p{L}\p{N} ]+$/u.test(nick)) return '별명은 글자, 숫자, 띄어쓰기만 쓸 수 있어요.'
  return null
}

/** 선생님 메모 이름 검사 (비워 두면 지움). 문제 없으면 null */
export function labelProblem(label) {
  if ([...label].length > LABEL_MAX) return `메모 이름은 ${LABEL_MAX}자까지예요.`
  return null
}
