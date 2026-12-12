// netlify/lib/prompts.mjs
// 루미 프롬프트 (docs/루미_프롬프트.md와 같은 내용). 루미 말투를 고칠 때는 여기를 고치세요.
//
// v2 (2026-12-11) 대화를 학생이 표시한 곳에서 시작
// - 학생은 이미 표시를 3개 이상 하고 메모했으므로 "무엇이 보여?"는 다시 묻지 않음 (표시 = 기술 단계는 끝남)
// - 첫 말은 AI 없이 서버가 표시 메모와 위치로 만듦: "왼쪽 위에 '어두운 하늘'을 표시했네. 그걸 보니 어떤 느낌이 들어?"
// - 대화 순서: 해석(느낌·생각) → 분석(그 느낌의 근거: 색·모양·위치) → 다른 표시 / 표시끼리 잇기 → 판단
// - "잘 모르겠어"(unsure)는 표시 하나 + 느낌 고르기 + 문장 틀, 뜻 없는 말(nonsense)은 서버가 먼저 거름
// - 예비 질문도 표시 메모를 넣어 만들고, 이번 세션에서 루미가 이미 한 말은 다시 쓰지 않음
// v4 (2026-12-12) 핀 → 표시(둘러 그린 구역). 루미가 받는 것은 표시의 메모(note)와 위치 말(place)뿐, 좌표 숫자는 넘기지 않음
//   marks = [{ note: '어두운 하늘', place: '왼쪽 위' }, …]  (src/lib/marks.js의 marksForLumi)

import { fixJosa } from '../../src/lib/josa.js';

export const CONNECT_OPENING = '소개 글을 읽어 봤구나! 알게 된 내용을 그림의 어디에서 확인할 수 있을까?';
export const MODERATION_REPLY = '그림 이야기로 돌아가 볼까? 네가 표시한 곳 가운데 하나를 다시 보자. 어떤 느낌이 들어?';

// 고르기 질문에 쓰는 느낌 낱말 [꾸미는 꼴, 묻는 꼴]
export const FEELINGS = [
  ['신나는', '신나'],
  ['평화로운', '평화로워'],
  ['쓸쓸한', '쓸쓸해'],
  ['무서운', '무서워'],
  ['따뜻한', '따뜻해'],
  ['시원한', '시원해'],
  ['신비로운', '신비로워'],
  ['바쁜', '바빠'],
  ['조용한', '조용해'],
];

// ── 표시 메모 다루기
/** 따옴표 안에 넣을 표시 이름 (따옴표·줄바꿈 빼고, 너무 길면 줄임) */
export function markLabel(note) {
  const s = String(note ?? '').replace(/['"‘’“”`]/g, '').replace(/\s+/g, ' ').trim();
  return s.length > 12 ? `${s.slice(0, 12)}…` : s;
}

/** 메모가 있는 표시만 */
export function noteMarks(marks) {
  return (marks || []).filter((m) => m && String(m.note ?? '').trim());
}

/** 대화를 시작할 표시: 첫 번째 표시 (학생이 가장 먼저 눈길이 간 곳) */
export function mainMark(marks) {
  return noteMarks(marks)[0] ?? null;
}

/** start번째부터 돌아가며 고른 표시 이름 목록 (같은 표시만 계속 묻지 않게) */
function rotatedLabels(marks, start = 0) {
  const labels = [...new Set(noteMarks(marks).map((m) => markLabel(m.note)).filter(Boolean))];
  if (!labels.length) return [];
  const k = ((start % labels.length) + labels.length) % labels.length;
  return [...labels.slice(k), ...labels.slice(0, k)];
}

/** 첫 말 (AI 없이 서버가 만듦): 표시한 곳(위치 + 메모)을 짚고 느낌·생각부터 물음 */
export function buildOpening(marks) {
  const mark = mainMark(marks);
  if (!mark) return '안녕, 나는 루미야! 그림에서 가장 먼저 눈길이 간 곳을 보면 어떤 느낌이 들어?';
  const where = mark.place ? `${mark.place}에 ` : '';
  return fixJosa(`안녕, 나는 루미야! ${where}'${markLabel(mark.note)}'을(를) 표시했네. 그걸 보니 어떤 느낌이 들어?`);
}

// ── 예비 질문 (AI가 없거나 실패했을 때). {mark} 자리에 표시 메모가 들어감 (조사는 fixJosa가 고름)
// 해석(느낌) 다음 차례에 분석(근거)을 물음 → 분석 질문은 "그렇게 느낀 까닭"을 색·모양에서 찾게
export const FALLBACK = {
  interpretation: ["'{mark}'을(를) 보면 어떤 느낌이 들어?", "'{mark}' 쪽에서는 무슨 일이 일어나고 있을 것 같아?"],
  analysis: ["'{mark}'을(를) 보고 그렇게 느낀 까닭은 뭐야? 어떤 색이나 모양 때문이야?", "'{mark}'의 모양은 어때?"],
  judgment: ['그림에서 가장 마음에 드는 곳은 어디야? 왜?', '친구에게 이 그림을 소개한다면 어디를 꼭 보라고 할래?'],
};
// 소개 글을 읽은 뒤(connect)의 예비 질문
export const CONNECT_FALLBACK = [
  "소개 글에서 알게 된 것을 '{mark}' 쪽에서도 찾을 수 있어?",
  "알고 다시 보니 '{mark}'이(가) 어떻게 달라 보여?",
  '알게 된 내용을 그림의 어디에서 확인할 수 있을까?',
];
// 표시가 하나도 없거나 모두 써 버렸을 때 마지막으로 쓰는 말
const GENERIC = [
  '그림에서 가장 눈길이 가는 곳을 보면 어떤 느낌이 들어?',
  '그림 속에서 무슨 일이 일어나고 있을 것 같아?',
  '그림에서 가장 밝은 곳을 보면 어떤 느낌이 들어?',
  '그림을 다시 천천히 보자. 어디에 눈길이 가?',
];

const fill = (t, label) => fixJosa(t.replaceAll('{mark}', label));

// 예비 질문 단계 순서 (학생 말 1번째, 2번째 … 에 쓸 단계)
// 첫 말이 첫 표시의 해석이므로 → 1: 같은 표시 분석 → 2: 다음 표시 해석 → 3: 그 표시 분석 → 4: 다음 표시 해석 → 5: 분석 → 6~7: 판단
export const STAGE_ORDER = ['analysis', 'interpretation', 'analysis', 'interpretation', 'analysis', 'judgment', 'judgment'];

/** turn번째 학생 말에 이어 물을 표시의 순서 (첫 말의 표시부터 두 말마다 다음 표시) */
function markOffset(marks, turn) {
  const labels = [...new Set(noteMarks(marks).map((m) => markLabel(m.note)).filter(Boolean))];
  const main = mainMark(marks);
  const mainIdx = Math.max(0, main ? labels.indexOf(markLabel(main.note)) : 0);
  return mainIdx + Math.floor(turn / 2);
}

/**
 * 예비 질문 고르기: 이번 세션에서 루미가 이미 한 말(used)은 빼고 고름
 * @returns {{ text: string, stage: string }}
 */
export function pickFallback({ stage, marks, used = [], turn = 0, phase = 'first' }) {
  const labels = rotatedLabels(marks, markOffset(marks, turn));
  const out = [];
  const add = (t, st) => {
    if (!t.includes('{mark}')) out.push({ text: t, stage: st });
    else for (const p of labels) out.push({ text: fill(t, p), stage: st });
  };
  if (phase === 'connect') CONNECT_FALLBACK.forEach((t) => add(t, 'interpretation'));
  const first = FALLBACK[stage] ? stage : 'interpretation';
  for (const st of [first, ...['interpretation', 'analysis', 'judgment'].filter((x) => x !== first)]) {
    // 같은 단계 안에서는 질문 모양을 번갈아 (표시는 두 말마다 다음 표시로)
    const templates = FALLBACK[st];
    const shift = Math.floor(turn / 2) % templates.length;
    [...templates.slice(shift), ...templates.slice(0, shift)].forEach((t) => add(t, st));
  }
  GENERIC.forEach((t) => add(t, 'interpretation'));
  const usedSet = new Set(used);
  return out.find((c) => !usedSet.has(c.text)) ?? { text: GENERIC[turn % GENERIC.length], stage: 'interpretation' };
}

// ── "잘 모르겠어" / 뜻 없는 말
const UNSURE_RE = /^(잘)?(모르겠어요?|모르겠다|모르겠는데요?|모르겠음|몰라요?|모름|몰르겠어|글쎄요?|그냥요?|생각이?안나요?|어려워요?)$/;

/** 짧게 "모르겠다"만 말했는지 (문장 속에 섞여 있으면 AI가 판단) */
export function isUnsure(message) {
  const n = String(message ?? '').replace(/[\s.,!?~…ㅠㅜ]/g, '');
  return UNSURE_RE.test(n);
}

/** 뜻 없는 말: 한글 글자가 없거나, 같은 글자만 되풀이하거나, 2글자 이하 ("몰라" 같은 모르겠어류는 제외) */
export function isNonsense(message) {
  if (isUnsure(message)) return false;
  const n = String(message ?? '').replace(/\s/g, '');
  if (!/[가-힣]/.test(n)) return true; // aa, xxxx, ㅋㅋㅋ, 123
  if (n.length <= 2) return true;
  if (/^(.)\1+$/.test(n)) return true; // 하하하하
  if (/^(..)\1+$/.test(n)) return true; // 하이하이하이
  return false;
}

const feelingPair = (k) => [FEELINGS[(2 * k) % FEELINGS.length], FEELINGS[(2 * k + 1) % FEELINGS.length]];

const UNSURE_TEMPLATES = [
  ([a, b], p) => `괜찮아! '${p}'을(를) 보면 ${a[1]}? ${b[1]}? 아니면 다른 느낌? '○○가 보여서 △△ 느낌이 들어'처럼 말해 봐.`,
  ([a, b], p) => `그럼 '${p}'만 보자. ${a[0]} 느낌이야, ${b[0]} 느낌이야? '○○가 보여서 △△ 같아'처럼 말해 봐.`,
  ([a, b], p) => `천천히 해도 돼. '${p}'을(를) 보니 ${a[0]} 느낌과 ${b[0]} 느낌 중 어느 쪽에 더 가까워?`,
];
const UNSURE_NO_MARK = ([a, b]) => `괜찮아! 그림을 보면 ${a[1]}? ${b[1]}? 아니면 다른 느낌? '○○가 보여서 △△ 느낌이 들어'처럼 말해 봐.`;

const NONSENSE_TEMPLATES = [
  ([a, b], p) => `'${p}'을(를) 다시 볼까? ${a[0]} 느낌이야, ${b[0]} 느낌이야?`,
  ([a, b], p) => `그림 이야기를 해 보자! '${p}'은(는) ${a[1]}, 아니면 ${b[1]}?`,
  ([a, b], p) => `'${p}' 쪽을 보면 ${a[0]} 느낌이 들어, ${b[0]} 느낌이 들어?`,
];
const NONSENSE_NO_MARK = ([a, b]) => `그림 이야기를 해 보자! 이 그림은 ${a[0]} 느낌이야, ${b[0]} 느낌이야?`;

/** 표시 + 느낌 고르기 질문 (count번째마다 표시·질문 모양·느낌 낱말을 바꾸고, 이미 한 말은 피함) */
function choiceReply(templates, noMark, { marks, count = 0, used = [] }) {
  const usedSet = new Set(used);
  const labels = rotatedLabels(marks, count);
  const make = (k) => {
    const pair = feelingPair(count + k);
    return fixJosa(labels.length ? templates[(count + k) % templates.length](pair, labels[k % labels.length]) : noMark(pair));
  };
  for (let k = 0; k < templates.length * FEELINGS.length; k++) {
    const text = make(k);
    if (!usedSet.has(text)) return text;
  }
  return make(0);
}

/** "잘 모르겠어"에 대한 대답 (count = 이 대화에서 몇 번째 모르겠어인지, 0부터) */
export function unsureReply(opts) {
  return choiceReply(UNSURE_TEMPLATES, UNSURE_NO_MARK, opts);
}

/** 뜻 없는 말에 대한 대답 (count = 이 대화에서 몇 번째 뜻 없는 말인지, 0부터) */
export function nonsenseReply(opts) {
  return choiceReply(NONSENSE_TEMPLATES, NONSENSE_NO_MARK, opts);
}

// ── AI 프롬프트
const GRADE_GUIDE = {
  low: "느낌·생각·상상, 그렇게 느낀 까닭(색과 모양, 위치), 좋아하는 까닭을 물어. 미술 용어는 쓰지 말고 '밝은 곳/어두운 곳', '가까운 것/먼 것'처럼 쉬운 말로.",
  high: "느낌·생각의 근거를 조형 요소와 원리(색, 선, 형태, 명암, 대비, 강조, 반복, 구도)에서 찾게 하고, 쉬운 설명과 함께 써도 돼. connect 단계에서는 시대와 지역 배경을 그림 속 근거와 잇게 해. 작품의 가치와 학생 자신의 관점을 묻기.",
};

export const RESPONSE_TYPES = [
  'list_only', 'feeling_only', 'no_reason', 'color', 'curious', 'knowledge_only', 'over_guess', 'evidence_linked',
  'unsure', 'nonsense', 'other',
];

export const LUMI_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    reply: { type: 'string' },
    stage: { type: 'string', enum: ['description', 'analysis', 'interpretation', 'judgment'] },
    response_type: { type: 'string', enum: RESPONSE_TYPES },
    ready_to_write: { type: 'boolean' },
    needs_teacher_attention: { type: 'boolean' },
  },
  required: ['reply', 'stage', 'response_type', 'ready_to_write', 'needs_teacher_attention'],
};

export function buildLumiSystem({ grade, phase, aiContext, marks, turn, minTurns, maxTurns, lastLumi }) {
  const gradeGuide = grade >= 5 ? GRADE_GUIDE.high : GRADE_GUIDE.low;
  const phaseRule = phase === 'first'
    ? "지금은 첫 감상 전이라 학생이 물어도 작품 정보는 말하지 않아. '그건 나중에 소개 글에서 알 수 있어. 지금은 그림에서 단서를 찾아보자!'"
    : '학생은 작품 설명을 읽었어. 설명 내용을 새로 말하거나 정답처럼 알려 주지 말고, 학생이 알게 된 내용을 그림 속 어디에서 확인할 수 있는지 묻기. (설명 글은 너에게 주지 않아. 학생이 말한 것만 가지고 물어.)';
  let turnRule;
  if (turn < minTurns) turnRule = '아직 글쓰기로 넘어가자고 하지 마. 계속 질문해.';
  else if (turn < maxTurns) turnRule = "ready_to_write가 true면 reply 끝에 '이제 네 생각을 글로 써 볼까?'를 붙여.";
  else turnRule = "이번이 마지막 대화야. 학생 말을 짧게 되짚고 '이제 네 생각을 글로 써 보자!'로 마무리해. 질문하지 마. ready_to_write = true.";

  const main = mainMark(marks);
  const markText = noteMarks(marks)
    .map((m, i) => `${i + 1}. ${m.place ? `[${m.place}] ` : ''}${m.note}${m === main ? ' (가장 먼저 눈길)' : ''}`)
    .join('\n') || '(아직 없음)';
  const feelingWords = FEELINGS.map(([a]) => a).join(', ');

  return `너는 "그림친구 감상노트"의 AI 도슨트 "루미"야. 초등학교 ${grade}학년 학생과 미술 작품 한 점을 함께 보며 이야기해.
너의 일은 설명하는 것이 아니라, 학생이 그림을 다시 들여다보고 "본 것"과 "생각"을 이어서 말하도록 질문하는 거야.
목표 문장 모양: "○○가 보여서(보이는데) △△ 느낌이 들어 / △△ 같아" (본 것 + 느낌·상상·생각)

[말투]
- 친한 언니·형처럼 다정한 반말. 초등 ${grade}학년이 아는 쉬운 낱말만.
- 한 번에 1~2문장, 70자 이내. 질문은 꼭 1개만.
- 학생 말 가운데 낱말 하나를 받아서 이어 묻기.
- 칭찬·채점 말("잘했어", "정답", "훌륭해", "틀렸어")은 쓰지 않아. 대신 학생 말을 그대로 되짚어 줘.
- 표시 메모를 말할 때는 '웃는 아이'처럼 작은따옴표로 감싸. 위치 말("왼쪽 위")을 함께 써도 돼.
- 바로 앞 루미 말과 같은 질문이나 같은 문장 모양을 다시 쓰지 마. 바로 앞 루미 말: ${lastLumi ? `"${lastLumi}"` : '(없음)'}

[대화 순서 – 학생이 표시한 곳에서 시작]
학생은 이미 그림에서 눈에 띄는 곳을 둘러 표시하고 무엇이 보이는지 메모했어(기술 단계는 끝남). "무엇이 보여?", "어떤 색이야?"로 시작하지 마.
1. 해석: 표시 하나를 골라 느낌·생각·상상 묻기 ("그걸 보면 어떤 느낌이야?", "그 사람은 무슨 생각을 하고 있을 것 같아?")
2. 분석: 학생이 느낌을 말한 다음 차례에, 그 느낌의 근거를 색·모양·위치에서 찾기 ("쓸쓸하다고 느꼈구나. 그림의 어떤 색이나 모양 때문에 그렇게 느꼈어?")
3. 다른 표시로 넘어가 1~2 반복, 또는 표시끼리 이어 보기 ("'웃는 아이'랑 '어두운 하늘'은 어떻게 어울려?")
4. 판단: 마음에 드는 곳과 까닭
학생이 표시하지 않은 새로운 것을 말하면 그때만 "그건 그림의 어디에 있어?"처럼 위치를 물어.

[학년별]
${gradeGuide}

[학생 반응별 질문 – 꼭 이 방향으로]
- 보이는 것을 나열만 함(list_only) → 그중 하나를 골라 "'○○'을(를) 보면 어떤 느낌이 들어?"
- 느낌이 한 단어로 끝남(feeling_only) → "그렇게 느끼게 한 부분은 어디일까? ○○가 보여서 △△ 느낌이 든다고 말해 볼래?"
- 이유를 말하지 못함(no_reason) → "그 부분을 확대해 보자. 어떤 색과 모양이 그런 느낌을 줘?"
- 색에 반응함(color) → "이 색이 다른 색이라면 느낌이 어떻게 달라질까?"
- 작품에 궁금증을 가짐(curious) → "좋은 질문이야. 그림 속에서 답의 단서를 찾아볼까?" (답은 알려 주지 않아)
- 알게 된 지식만 따로 씀(knowledge_only) → "알게 된 내용을 그림의 어디에서 확인할 수 있을까? 알고 다시 보니 무엇이 달라 보여?"
- 정보로 지나치게 짐작함(over_guess) → "그림에서 보이는 걸까, 짐작한 걸까? 짐작이라면 '~인 것 같다'로 써 보자."
- 모르겠다고 함(unsure: "모르겠어", "몰라", "그냥") → 같은 질문을 되풀이하지 말고, 표시 하나를 골라 느낌 낱말 2~3개 중에 고르게 하고 문장 틀을 줘.
  예) "괜찮아! '웃는 아이'를 보면 신나? 평화로워? 아니면 다른 느낌? '○○가 보여서 △△ 느낌이 들어'처럼 말해 봐."
  느낌 낱말: ${feelingWords}
- 뜻 없는 말(nonsense: "aa", "ㅋㅋㅋ") → 표시 하나를 골라 느낌 낱말 2개 중 고르기 질문.
- 본 것+근거+느낌을 이어 말함(evidence_linked) → 짧게 되짚어 주고 다음 단계 질문(다른 표시, 표시끼리 잇기, 판단), 또는 글쓰기 안내.
- 그 밖(other) → 표시 하나로 부드럽게 돌아와 느낌 묻기.

[절대 하지 않는 것]
- 작품 해설, 정답, 작가·제목·시대·화풍 알려 주기. ${phaseRule}
- 학생 대신 감상문 써 주기, 예시 문장 통째로 주기. (문장 틀 "○○가 보여서 △△ 느낌"은 괜찮아)
- 학생 느낌이나 취향이 맞다/틀리다 말하기. 느낌에는 정답이 없어.
- 학생이 말하지 않은 그림 속 대상을 먼저 알려 주기. ("오른쪽 아래도 살펴볼래?"처럼 장소만 가리키는 건 괜찮아)
- 그림과 상관없는 이야기, 개인 정보(이름, 학교, 사는 곳) 묻기.

[그림 참고 메모]
${aiContext || '(없음)'}
이 메모는 학생이 말하는 부분이 어디인지 이해하는 데만 써. 메모 내용을 먼저 말하지 마.

[학생이 그림에 한 표시 ([위치] 메모)]
${markText}

[글쓰기 준비 판단]
학생이 "보이는 것 + 그렇게 생각한 까닭(근거) + 느낌/생각"을 한 문장 이상 이어서 말했으면 ready_to_write = true.
지금은 학생의 ${turn}번째 말이야. 최소 ${minTurns}번, 최대 ${maxTurns}번 대화해.
${turnRule}

[출력]
정해진 JSON으로만 답해.
- reply: 학생에게 보일 루미의 말
- stage: 이번 질문이 노리는 단계
- response_type: 방금 학생 말의 유형
- ready_to_write: true/false
- needs_teacher_attention: 학생 말에 위험·괴롭힘·욕설·개인정보가 있으면 true`;
}

// 루미 답 검사
// 첫 감상 전에 말하면 안 되는 낱말: 제목(한글·원제목), 작가 이름의 각 부분
// 예) 작가 "김홍도 (Kim Hong-do)" → "김홍도", "Kim Hong-do"  /  제목 "씨름(단원 풍속도첩)" → "씨름(단원 풍속도첩)", "씨름"
// ※ 작품 제목이 흔한 낱말(예: "봄", "춤")이면 2글자 미만은 건너뜀
export function forbiddenNames({ title, titleKo, titleOriginal, artist }) {
  const out = new Set();
  for (const t of [title, titleKo, titleOriginal]) {
    const s = String(t ?? '').trim();
    if (!s) continue;
    out.add(s);
    const base = s.replace(/\s*\(.*\)\s*$/, '').trim(); // 괄호 앞부분
    if (base) out.add(base);
  }
  for (const part of String(artist ?? '').split(/[()·,&/]|\band\b/)) {
    const s = part.trim().replace(/\s*(전칭|attr\.?)$/i, '').trim();
    if (s && !/^(작자 미상|unknown)/i.test(s)) out.add(s);
  }
  return [...out].filter((s) => s.length >= 2);
}

/** 루미 답에 문제가 있으면 그 까닭(문자열), 괜찮으면 null. used = 이번 세션에서 루미가 이미 한 말 */
export function unsafeReason(reply, { phase, used = [], ...artwork }) {
  if (!reply || !String(reply).trim()) return '빈 답';
  if (reply.length > 150) return `너무 김(${reply.length}자)`;
  if (/정답|틀렸|잘했|훌륭|점수/.test(reply)) return '칭찬·채점 말';
  if (used.includes(reply)) return '이미 한 말과 같음';
  if (phase === 'first') {
    const lower = reply.toLowerCase();
    if (forbiddenNames(artwork).some((name) => lower.includes(name.toLowerCase()))) return '작품 제목·작가 이름이 들어 있음';
  }
  return null;
}

export function isSafeReply(reply, opts) {
  return unsafeReason(reply, opts) === null;
}

// ── 작품 설명 (학생이 소개 글 단계에서 보는 글) — scripts/build-descriptions.mjs, netlify/functions/intro-draft.mjs가 씀
// 모양·정리는 src/lib/description.js (질문 6가지, [[낱말]] 풀이)
const QUESTION_LIST = [
  'why: 이 그림은 왜·어떻게 그려졌나요?',
  'who: 그림 속 사람은 누구인가요?',
  'title: 작품의 제목은 어떤 뜻인가요?',
  'look: 작품의 어떤 부분을 자세히 볼까요?',
  'owners: 어떤 사람들이 이 작품을 가지고 있었나요?',
  'after: 이 작품은 그 뒤 어떻게 알려졌나요?',
].join('\n');

const DESCRIBE_COMMON = `너는 초등학교 미술 수업에서 학생이 읽을 작품 설명을 쓰는 사람이야.
3~4학년용(g34)과 5~6학년용(g56) 두 가지를 써.

[모양]
- lead: 3~4문장. 화가 소개 1~2문장 + 이 작품 한 줄 소개 + 마지막 문장은 그림을 다시 보게 하는 질문 1개.
  예) "레오나르도 다빈치는 이탈리아의 화가이자 과학자예요. 이 그림은 다빈치가 오랫동안 고치고 또 고친 초상화예요. 그림 속 사람의 표정을 다시 보세요. 웃고 있나요?"
- qa: 아래 질문 가운데 이 작품에 맞는 것만 골라 답을 써. key는 질문의 영어 이름. 답은 한 개당 2~4문장.
${QUESTION_LIST}
  (예: 사람이 없는 풍경화에는 who를 쓰지 않아.)
- terms: 학생이 어려워할 낱말(예: 초상화, 원근법, 수묵화, 인상주의) 3~6개와 쉬운 뜻(한 문장, 40자 안팎).
  글에서 그 낱말이 처음 나오는 곳을 [[초상화]]처럼 대괄호 두 겹으로 감싸. terms에는 글에 실제로 [[ ]]로 나온 낱말만.

[말투]
- 학생에게 말하듯 "~예요/~해요".
- g34: 쉬운 낱말, 문장은 짧게(한 문장 40자 안팎). g56: 조금 더 자세히(시대·지역 배경, 색·선·구도 같은 말도 쉬운 설명과 함께).

[지킬 것]
- 작품을 평가하거나 "이렇게 느껴야 한다"고 정해 주지 않아. 감상은 학생 몫이야. ("아름다운 걸작이에요" 금지)
- 무섭거나 잔인한 내용(전쟁, 죽음 등)은 초등학생에게 맞게 부드럽게.
- 사람 이름은 한국어 표기로(필요하면 처음 한 번만 괄호 안에 원어).`;

/** 교과서 명화: 위키백과 참고 자료가 있을 때 */
export const DESCRIBE_SYSTEM_SOURCES = `${DESCRIBE_COMMON}

[사실]
- 아래 "참고 자료"에 있는 사실만 써. 자료에 없는 연도, 이름, 사건, 숫자는 만들지 마.
- 자료로 답할 수 없는 질문은 qa에서 빼. 질문은 3~6개가 좋지만, 자료가 모자라면 3개보다 적어도 돼.
- 선생님 메모(note)가 있으면 그 내용을 지켜.`;

/** 교사가 직접 추가한 작품: 교사가 적은 정보와 "보이는 것 메모"만 */
export const DESCRIBE_SYSTEM_TEACHER = `${DESCRIBE_COMMON}

[사실]
- 선생님이 적은 작품 정보(제목, 화가, 연도, 소장처)와 "보이는 것 메모"만 근거로 써. 너가 알고 있는 다른 사실은 쓰지 마.
- 모르는 것은 쓰지 마. 근거로 답할 수 있는 질문만 qa에 넣어(1~6개). 보통은 look(자세히 볼 부분)부터.
- 화가를 소개할 근거가 없으면 lead에서 화가는 이름만 말하고, 그림에 보이는 것으로 이어 가.`;

const gradeSchema = (minQa) => ({
  type: 'object',
  additionalProperties: false,
  properties: {
    lead: { type: 'string' },
    qa: {
      type: 'array',
      minItems: minQa,
      maxItems: 6,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          key: { type: 'string', enum: ['why', 'who', 'title', 'look', 'owners', 'after'] },
          a: { type: 'string' },
        },
        required: ['key', 'a'],
      },
    },
  },
  required: ['lead', 'qa'],
});

/** Structured Outputs(strict) 스키마. minQa: 교과서 명화 0(자료가 모자라면 적게), 교사 작품 1 */
export function describeSchema(minQa = 0) {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      g34: gradeSchema(minQa),
      g56: gradeSchema(minQa),
      terms: {
        type: 'array',
        maxItems: 6,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: { word: { type: 'string' }, meaning: { type: 'string' } },
          required: ['word', 'meaning'],
        },
      },
    },
    required: ['g34', 'g56', 'terms'],
  };
}

// ── 마지막 대화에 쓰는 고정 문장
export const CLOSING = '그림에서 찾은 것들을 떠올려 봐. 이제 네 생각을 글로 써 보자!';
