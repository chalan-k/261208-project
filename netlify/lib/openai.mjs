// netlify/lib/openai.mjs – OpenAI 호출 도우미 (lumi-chat, intro-draft가 함께 씀)
// 확인한 공식 문서 (2026-12):
//   Responses API      https://developers.openai.com/api/reference/resources/responses/methods/create
//   Structured Outputs https://developers.openai.com/api/docs/guides/structured-outputs
//   Moderation         https://developers.openai.com/api/docs/guides/moderation
//
// [참고 코드에서 고친 점]
// - output_text를 바로 JSON.parse 하던 것 → 거절(refusal)·미완성(incomplete) 응답을 먼저 확인
// - store: false → 학생 대화가 OpenAI 쪽에 저장되지 않게 (기본값은 true)
// - max_output_tokens로 답 길이 상한 (비용·지연 방지)
// - 클라이언트를 파일을 불러올 때 만들면 키가 없을 때 함수가 시작되지 않음 → 필요할 때 만듦

import OpenAI from 'openai';

export const aiEnabled = Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_MODEL);

let client = null;
export function getOpenAI() {
  if (!aiEnabled) throw new Error('OPENAI_API_KEY / OPENAI_MODEL이 설정되지 않음');
  return (client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY }));
}

/**
 * Structured Outputs(json_schema, strict)로 답을 받아 객체로 돌려줌.
 * 거절·미완성·형식 오류면 Error를 던짐 → 부르는 쪽에서 예비 답으로 바꿈
 */
export async function createStructured({ instructions, input, name, schema, maxOutputTokens = 800, timeout = 20_000 }) {
  const r = await getOpenAI().responses.create(
    {
      model: process.env.OPENAI_MODEL,
      instructions,
      input,
      store: false,
      max_output_tokens: maxOutputTokens,
      text: { format: { type: 'json_schema', name, strict: true, schema } },
    },
    { timeout, maxRetries: 1 },
  );

  if (r.status === 'incomplete') {
    throw new Error(`응답이 끝나지 않음: ${r.incomplete_details?.reason ?? 'unknown'}`);
  }
  for (const item of r.output ?? []) {
    if (item.type !== 'message') continue;
    for (const part of item.content ?? []) {
      if (part.type === 'refusal') throw new Error(`모델이 거절함: ${part.refusal}`);
    }
  }
  return JSON.parse(r.output_text);
}

/** 입력 거르기 (Moderation, 무료). 실패하면 false (대화는 계속, 서버 로그에 남김) */
export async function isFlagged(text) {
  try {
    const mod = await getOpenAI().moderations.create({ model: 'omni-moderation-latest', input: text });
    return Boolean(mod.results?.[0]?.flagged);
  } catch (e) {
    console.error('moderation 실패', e);
    return false;
  }
}
