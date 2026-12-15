// 갤러리 카드 (학생 갤러리, 교사 갤러리 관리가 함께 씀)
import { esc } from '../lib/dom.js'
import { sizedImage, localThumb } from '../lib/image.js'
import { splitSentences } from '../lib/metrics.js'
import { displayTitle } from '../lib/artwork.js'
import { markedImageHtml } from './markLayer.js'
import { seoulDayLabel, toMs } from '../lib/seoulDay.js'

/** 반 설정(nameDisplay)에 따른 이름: 별명 / 번호 / 표시 안 함 */
export function displayName(item, nameDisplay) {
  if (nameDisplay === 'number') return `${item.number}번`
  if (nameDisplay === 'none') return '우리 반 친구'
  return item.nickname || `${item.number}번`
}

/** 감상문을 문장 단위로 (문장마다 길게 누르거나 Enter로 담을 수 있게) */
function sentencesHtml(text, pickable) {
  return String(text ?? '')
    .split(/\n+/)
    .filter((line) => line.trim())
    .map((line) => {
      const parts = splitSentences(line)
      const body = (parts.length ? parts : [line])
        .map((s) =>
          pickable
            ? `<span class="sent" tabindex="0" role="button" data-sent="${esc(s)}"
                     aria-label="${esc(s)} (길게 누르거나 Enter: 표현 담기)">${esc(s)}</span>`
            : `<span class="sent">${esc(s)}</span>`,
        )
        .join(' ')
      return `<p>${body}</p>`
    })
    .join('')
}

/**
 * @param item gallery 문서 ({ id, number, nickname, artworkId, finalEssay, marks, hidden, revisedAt })
 * 그림 위 표시는 그린 뒤 bindMarkedImages(목록)로 위치를 맞춤
 * @param opts.artwork 작품 문서 (없으면 그림 없이)
 * @param opts.name 보여 줄 이름
 * @param opts.showTitle 작품 제목을 보여 줄지 (학생: 자기가 감상한 작품만)
 * @param opts.mine 내 글인지
 * @param opts.pickable 문장을 담을 수 있게 할지 (학생 3차시 활동)
 * @param opts.actions 카드 아래에 넣을 버튼 HTML
 */
export function galleryCardHtml(item, { artwork, name, showTitle, mine, pickable, actions = '' }) {
  const title = artwork && showTitle ? `「${esc(displayTitle(artwork))}」 ${esc(artwork.artist)}` : '그림'
  return `
    <article class="g-card ${item.hidden ? 'is-hidden' : ''} ${mine ? 'is-mine' : ''}" data-id="${esc(item.id)}" data-artwork="${esc(item.artworkId)}">
      ${artwork ? markedImageHtml({ src: localThumb(artwork), fallback: sizedImage(artwork.imageUrl, 500), alt: title, marks: item.marks, className: 'g-card__img' }) : ''}
      <div class="g-card__body">
        <p class="g-card__meta">
          <span class="g-card__name">${esc(name)}${mine ? ' (나)' : ''}</span>
          ${item.revisedAt ? '<span class="badge">고쳐 씀</span>' : ''}
          ${item.hidden ? '<span class="badge badge--off">숨김</span>' : ''}
          ${toMs(item.recordAt ?? item.createdAt) ? `<span class="g-card__date mono">${esc(seoulDayLabel(toMs(item.recordAt ?? item.createdAt)))}</span>` : ''}
        </p>
        ${showTitle && artwork ? `<p class="g-card__title">${title}</p>` : ''}
        <div class="g-card__essay" data-from="${esc(name)}">${sentencesHtml(item.finalEssay, pickable && !mine)}</div>
        ${actions ? `<div class="g-card__actions">${actions}</div>` : ''}
      </div>
    </article>`
}
