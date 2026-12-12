// 따옴표로 감싼 낱말 뒤 조사 고르기: "'웃는 아이'을(를)" → "'웃는 아이'를"
// 루미 첫 말·예비 질문(서버 prompts.mjs, 화면 lumiChat.js)이 함께 씀
// 끝 글자가 한글이 아니면(숫자·영어·…) 그대로 "을(를)"

const PAIRS = { '을(를)': ['을', '를'], '은(는)': ['은', '는'], '이(가)': ['이', '가'], '와(과)': ['과', '와'] }

function hasBatchim(word) {
  const ch = String(word).trim().slice(-1)
  const code = ch.charCodeAt(0) - 0xac00
  if (code < 0 || code > 11171) return null
  return code % 28 !== 0
}

/** 문장 속 "'낱말'을(를)" 같은 자리를 알맞은 조사로 */
export function fixJosa(text) {
  return String(text).replace(/'([^']+)'(을\(를\)|은\(는\)|이\(가\)|와\(과\))/g, (all, word, pair) => {
    const b = hasBatchim(word)
    if (b === null) return all
    const [withB, withoutB] = PAIRS[pair]
    return `'${word}'${b ? withB : withoutB}`
  })
}
