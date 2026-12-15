// "나의 갤러리"(내 포트폴리오) 카드와 크게 보기 — 학생 나의 갤러리(records.html)와 교사 학생 기록 보기(읽기만)가 함께 씀
// - 카드: 같은 크기, 그림은 고정 비율 칸 + contain(표시 모양을 얇게 겹침) / 작품 제목 / 감상 첫 줄(2줄 말줄임) / 날짜 / 공개 상태
//   학생: 카드 아래에 [✏️ 감상 고치기] [갤러리에 올리기 / 갤러리에서 내리기] 늘 보임
// - 크게 보기: 큰 그림 + 표시와 메모, 첫 감상, 최종 감상, 루미 대화(접어 둠), 날짜 (+ 고치기 모드: 최종 글과 표시 메모를 고침)
// - 공개 상태 = gallery/{세션 ID} 문서: 없으면 "나만 보기", 있으면 "갤러리에 올림", hidden이면 "선생님이 숨긴 글이에요"
import { esc, paragraphs } from '../lib/dom.js'
import { sizedImage, localThumb } from '../lib/image.js'
import { displayTitle } from '../lib/artwork.js'
import { sessionMarks } from '../lib/marks.js'
import { latestEssay } from '../lib/store.js'
import { seoulDayLabel, toMs } from '../lib/seoulDay.js'
import { markedImageHtml } from './markLayer.js'

/** 'posted' | 'private' | 'hidden' */
export function galleryState(galleryDoc) {
  if (!galleryDoc) return 'private'
  return galleryDoc.hidden ? 'hidden' : 'posted'
}
const STATE_TEXT = { posted: '갤러리에 올림', private: '나만 보기', hidden: '선생님이 숨긴 글이에요' }

const doneAt = (s) => s.recordAt ?? s.timing?.doneAt ?? s.updatedAt
const dateText = (s) => (toMs(doneAt(s)) ? seoulDayLabel(toMs(doneAt(s))) : '')
const titleOf = (a) => (a ? displayTitle(a) : '그림')
const firstLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()

/** 갤러리 올리기/내리기 버튼 (숨긴 글은 잠김) */
export function galleryButtonHtml(s, state) {
  if (state === 'hidden') return `<button type="button" class="nbtn" disabled title="선생님이 숨긴 글이에요">선생님이 숨긴 글이에요</button>`
  return state === 'posted'
    ? `<button type="button" class="nbtn" data-unpost="${esc(s.id)}">갤러리에서 내리기</button>`
    : `<button type="button" class="nbtn nbtn--dark" data-post="${esc(s.id)}">갤러리에 올리기</button>`
}

/**
 * 카드 한 장
 * @param opts.readOnly 교사(읽기만): 버튼 대신 고침 횟수
 */
export function portfolioCardHtml(s, { artwork, galleryDoc, readOnly = false, star = null }) {
  const state = galleryState(galleryDoc)
  const edits = s.editCount ?? (s.revisions?.length ?? 0)
  return `<li class="pf-card" data-session="${esc(s.id)}">
    <button type="button" class="pf-card__open" data-open="${esc(s.id)}" aria-label="크게 보기: ${esc(titleOf(artwork))}">
      ${artwork ? markedImageHtml({ src: localThumb(artwork), fallback: sizedImage(artwork.thumbUrl || artwork.imageUrl, 500), title: titleOf(artwork), marks: sessionMarks(s), className: 'pf-card__img' }) : '<span class="pf-card__img"></span>'}
      <span class="pf-card__body">
        <span class="pf-card__title">${esc(titleOf(artwork))}</span>
        <span class="pf-card__who">${esc([artwork?.artist, artwork?.year].filter(Boolean).join(' · '))}</span>
        <span class="pf-card__first">${esc(firstLine(latestEssay(s))) || '<span class="sub">글이 없어요</span>'}</span>
        <span class="pf-card__meta">
          <span>${esc(dateText(s))}</span>
          <span class="pf-state pf-state--${state}">${STATE_TEXT[state]}</span>
          ${readOnly && edits ? `<span class="pf-state">고침 ${edits}번</span>` : ''}
        </span>
      </span>
    </button>
    ${star ?? ''}
    ${
      readOnly
        ? ''
        : `<div class="pf-card__actions">
             <button type="button" class="nbtn" data-edit="${esc(s.id)}">✏️ 감상 고치기</button>
             ${galleryButtonHtml(s, state)}
           </div>`
    }
  </li>`
}

function chatHtml(s) {
  const chat = (s.chat ?? []).filter((m) => m.text)
  if (!chat.length) return '<p class="sub">대화가 없어요.</p>'
  return `<ol class="pf-chat">${chat
    .map((m) => `<li class="pf-chat__msg pf-chat__msg--${m.role === 'lumi' ? 'lumi' : 'me'}"><b>${m.role === 'lumi' ? '루미' : '나'}</b> ${esc(m.text)}</li>`)
    .join('')}</ol>`
}

/**
 * 크게 보기 (가운데 창 안쪽)
 * @param opts.editing 고치기 모드 (최종 글·표시 메모를 글 칸으로)
 * @param opts.picked 우리 반 갤러리에서 담아 온 표현 [{ text }] (고치기 모드에서 눌러 넣기)
 * @param opts.readOnly 교사
 */
export function portfolioDetailHtml(s, { artwork, galleryDoc, editing = false, picked = [], readOnly = false }) {
  const state = galleryState(galleryDoc)
  const marks = sessionMarks(s)
  const canEditNotes = editing && Array.isArray(s.marks) // 예전 핀(pins) 기록은 메모를 고치지 않음
  const circled = (n) => String.fromCharCode(0x2460 + n - 1)
  return `<div class="pf-detail">
    <div class="pf-detail__art">
      ${artwork ? markedImageHtml({ src: sizedImage(artwork.imageUrl, 1280), alt: titleOf(artwork), marks, className: 'pf-detail__img', natural: true, loading: 'eager' }) : ''}
    </div>
    <div class="pf-detail__text">
      <h2 class="pf-detail__title" id="pf-detail-title">${esc(titleOf(artwork))} ${artwork?.artist ? `<span class="sub">${esc(artwork.artist)}</span>` : ''}</h2>
      <p class="pf-detail__meta">${esc(dateText(s))} · <span class="pf-state pf-state--${state}">${STATE_TEXT[state]}</span></p>

      <h3>내가 한 표시</h3>
      ${
        marks.length
          ? `<ol class="pf-marks">${marks
              .map(
                (m, i) => `<li><span class="pf-marks__num" aria-hidden="true">${circled(i + 1)}</span>
                  ${
                    canEditNotes
                      ? `<input type="text" class="pf-input" data-note="${esc(m.id)}" maxlength="60" value="${esc(m.note ?? '')}" aria-label="표시 ${i + 1} 메모">`
                      : `<span>${esc(m.note || '(메모 없음)')}</span>`
                  }
                  <span class="sub">${esc(m.place ?? '')}</span></li>`,
              )
              .join('')}</ol>`
          : '<p class="sub">표시가 없어요.</p>'
      }

      <h3>첫 감상</h3>
      <div class="pf-essay">${paragraphs(s.firstEssay)}</div>

      <h3>감상 더해 쓰기 <span class="sub">(최종 글)</span></h3>
      ${
        editing
          ? `${
              picked.length
                ? `<p class="sub">우리 반 갤러리에서 담은 표현 (누르면 글에 넣어요)</p>
                   <div class="chips pf-picked">${picked.map((p) => `<button type="button" class="chip" data-put="${esc(p.text)}">"${esc(p.text)}"</button>`).join('')}</div>`
                : ''
            }
             <textarea class="pf-input pf-textarea" data-essay rows="9" aria-label="최종 감상 글">${esc(latestEssay(s))}</textarea>
             <p class="form-error" data-edit-error hidden></p>`
          : `<div class="pf-essay">${paragraphs(latestEssay(s))}</div>`
      }

      <details class="pf-chat-box">
        <summary>루미와 나눈 대화</summary>
        ${chatHtml(s)}
      </details>

      ${
        readOnly
          ? ''
          : `<div class="pf-detail__actions">${
              editing
                ? `<button type="button" class="nbtn" data-cancel-edit>취소</button>
                   <button type="button" class="nbtn nbtn--dark" data-save-edit="${esc(s.id)}">저장</button>`
                : `<button type="button" class="nbtn" data-edit="${esc(s.id)}">✏️ 감상 고치기</button>
                   ${galleryButtonHtml(s, state)}`
            }</div>`
      }
    </div>
  </div>`
}
