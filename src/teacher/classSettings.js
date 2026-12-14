// [반 설정] 왼쪽 칸: 지금 고른 반의 설정 (기능명세 5-2)
// ① 작품 고르기 화면(카드만 / 카드+전체 목록) ② 우리 반 갤러리(스위치, 켜면 올리기 방식·이름 표시)
// ②-1 별명: [별명 바꾸기 막기] 스위치 (classes.nicknameLocked — 켜면 학생은 별명을 못 바꾸고 선생님이 [학생] 표에서 정해 줌) ③ 루미 대화 횟수
// ④ 아래쪽 저장 막대 (바꾸면 "저장하지 않은 변경이 있어요" → [되돌리기] [설정 저장])
// 상자마다 굵은 제목 + 회색 한 줄 설명, 긴 설명은 (?)를 누르면 펼쳐짐
// 학생에게 보여 줄 작품은 [작품] 탭에서 (여기서는 다루지 않음)
import { esc } from '../lib/dom.js'
import { updateClassSettings } from '../lib/store.js'
import { MAX_CARDS } from '../lib/showArtworks.js'
import { createSaveBar } from '../components/saveBar.js'
import { confirmBox } from '../components/confirmBox.js'

// 보안 규칙(firestore.rules)이 "루미와 3번 이상"을 요구하므로 최소는 3 아래로 내릴 수 없음
const MIN_TURNS_FLOOR = 3
const MAX_TURNS_CEIL = 10

const seg = (name, value, checked, label) =>
  `<label class="seg__item"><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''}><span>${label}</span></label>`

/** 한 줄 설명 + (?)를 누르면 펼쳐지는 긴 설명 */
const desc = (short, more) => `
  <div class="cs-desc-row">
    <p class="cs-desc">${short}</p>
    ${more ? `<details class="more"><summary aria-label="자세한 설명">?</summary><p class="cs-desc">${more}</p></details>` : ''}
  </div>`

export async function renderClassSettings(host, ctx) {
  const cls = ctx.currentClass
  if (!cls) {
    host.innerHTML = '<p class="cs-desc">반을 만들면 여기에서 그 반의 설정을 바꿀 수 있어요.</p>'
    return
  }

  const gallery = { open: true, postMode: 'student', nameDisplay: 'nickname', ...(cls.gallery ?? {}) }
  const lumi = { minTurns: 3, maxTurns: 7, connectTurns: 3, ...(cls.lumi ?? {}) }

  host.innerHTML = `
    <p class="cs-head">「${esc(cls.name)}」 설정 <span class="cs-desc mono">${esc(cls.classCode)} · ${esc(cls.gradeLevel)}학년</span></p>
    <form class="cs-form" data-form novalidate>

      <fieldset class="cs-card">
        <legend class="cs-card__title">작품 고르기 화면</legend>
        ${desc(
          '학생이 작품을 고르는 화면 모양이에요.',
          `카드는 그림의 일부분만 보여 줘요(한 번에 ${MAX_CARDS}장). 보여 줄 작품이 ${MAX_CARDS}점보다 많으면 [다른 카드 ${MAX_CARDS}장 보기]와 [전체 목록에서 고르기]가 저절로 나와요.`,
        )}
        <div class="seg" role="radiogroup" aria-label="작품 고르기 화면">
          ${seg('chooseMode', 'card', cls.chooseMode !== 'card_and_list', '카드만')}
          ${seg('chooseMode', 'card_and_list', cls.chooseMode === 'card_and_list', '카드 + 전체 목록')}
        </div>
      </fieldset>

      <fieldset class="cs-card">
        <legend class="cs-card__title">우리 반 갤러리</legend>
        ${desc('완성한 감상을 반 친구들과 함께 봐요.', '갤러리를 닫으면 학생 화면의 [우리 반 갤러리]에 "선생님이 갤러리를 열면 볼 수 있어요"가 보여요. 올린 글은 [갤러리 관리] 탭에서 숨길 수 있어요.')}
        <label class="switch">
          <input type="checkbox" role="switch" name="galleryOpen" ${gallery.open ? 'checked' : ''}>
          <span class="switch__track" aria-hidden="true"></span>
          <span class="switch__label">갤러리 열기</span>
        </label>
        <div class="cs-sub" data-gallery-more>
          <p class="cs-sub__title" id="cs-post-title">올리기 방식</p>
          <div class="seg" role="radiogroup" aria-labelledby="cs-post-title">
            ${seg('postMode', 'student', gallery.postMode !== 'auto', '학생이 올릴지 고르기')}
            ${seg('postMode', 'auto', gallery.postMode === 'auto', '완성하면 바로 올리기')}
          </div>
          <p class="cs-sub__title" id="cs-name-title">이름 표시</p>
          <div class="seg" role="radiogroup" aria-labelledby="cs-name-title">
            ${seg('nameDisplay', 'nickname', gallery.nameDisplay === 'nickname', '별명')}
            ${seg('nameDisplay', 'number', gallery.nameDisplay === 'number', '번호')}
            ${seg('nameDisplay', 'none', gallery.nameDisplay === 'none', '표시 안 함')}
          </div>
        </div>
      </fieldset>

      <fieldset class="cs-card">
        <legend class="cs-card__title">별명</legend>
        ${desc('학생은 [내 정보]에서 별명을 하루 3번까지 바꿀 수 있어요.', '막으면 학생 화면에는 "선생님이 별명을 정해 줘요"만 보이고, 처음 들어올 때 별명 정하기도 건너뛰어요. 별명은 [학생] 탭의 학생 표에서 칸을 눌러 정해 주세요.')}
        <label class="switch">
          <input type="checkbox" role="switch" name="nicknameLocked" ${cls.nicknameLocked === true ? 'checked' : ''}>
          <span class="switch__track" aria-hidden="true"></span>
          <span class="switch__label">별명 바꾸기 막기</span>
        </label>
      </fieldset>

      <fieldset class="cs-card">
        <legend class="cs-card__title">루미 대화 횟수</legend>
        ${desc(
          '학생이 루미에게 말하는 횟수예요.',
          `최소 횟수를 넘기면 "첫 감상 쓰러 가기" 버튼이 눌러지고, 최대 횟수가 되면 루미가 대화를 마무리해요. 최소는 ${MIN_TURNS_FLOOR}번 이상, 최대는 ${MAX_TURNS_CEIL}번까지예요.`,
        )}
        <div class="cs-turns">
          <label for="cs-min">최소</label>
          <input id="cs-min" class="cs-input cs-input--num" name="minTurns" type="number" inputmode="numeric" min="${MIN_TURNS_FLOOR}" max="${MAX_TURNS_CEIL}" value="${esc(lumi.minTurns)}" />
          <span>번</span>
          <span class="cs-turns__dot" aria-hidden="true">·</span>
          <label for="cs-max">최대</label>
          <input id="cs-max" class="cs-input cs-input--num" name="maxTurns" type="number" inputmode="numeric" min="${MIN_TURNS_FLOOR}" max="${MAX_TURNS_CEIL}" value="${esc(lumi.maxTurns)}" />
          <span>번</span>
        </div>
      </fieldset>

      <p class="form-error" data-error role="alert" hidden></p>
    </form>
    <div data-savebar></div>`

  const $ = (sel) => host.querySelector(sel)
  const form = $('[data-form]')
  const f = form.elements
  const error = $('[data-error]')
  const showError = (msg, field) => {
    error.textContent = msg || ''
    error.hidden = !msg
    field?.focus()
  }
  const syncGallery = () => ($('[data-gallery-more]').hidden = !f.galleryOpen.checked)

  const bar = createSaveBar($('[data-savebar]'), {
    label: '설정 저장',
    onSave: save,
    onReset: () => {
      form.reset() // 처음 그린 값(=저장된 값)으로
      showError('')
      syncGallery()
    },
  })
  ctx.setLeaveGuard?.(async () =>
    !bar.dirty ||
    confirmBox({
      title: '저장하지 않은 변경이 있어요',
      message: '반 설정을 바꾼 것이 아직 저장되지 않았어요. 저장하지 않고 나갈까요?',
      ok: '저장하지 않고 나가기',
      cancel: '머무르기',
    }),
  )

  form.addEventListener('input', () => bar.setDirty(true))
  form.addEventListener('change', () => {
    bar.setDirty(true)
    syncGallery()
  })
  form.addEventListener('submit', (e) => e.preventDefault()) // Enter로 저장되지 않게 (저장은 아래 막대)

  async function save() {
    showError('')
    const minTurns = Number(f.minTurns.value)
    const maxTurns = Number(f.maxTurns.value)
    if (!Number.isInteger(minTurns) || minTurns < MIN_TURNS_FLOOR || minTurns > MAX_TURNS_CEIL) {
      showError(`최소 횟수는 ${MIN_TURNS_FLOOR}~${MAX_TURNS_CEIL}로 넣어 주세요.`, f.minTurns)
      return false
    }
    if (!Number.isInteger(maxTurns) || maxTurns < minTurns || maxTurns > MAX_TURNS_CEIL) {
      showError(`최대 횟수는 최소 횟수(${minTurns}) 이상, ${MAX_TURNS_CEIL} 이하로 넣어 주세요.`, f.maxTurns)
      return false
    }
    try {
      // 학생에게 보여 줄 작품(artworkShow)은 [작품] 탭이 저장하므로 여기서는 건드리지 않음
      await updateClassSettings(cls.classCode, {
        chooseMode: f.chooseMode.value === 'card_and_list' ? 'card_and_list' : 'card',
        gallery: {
          open: f.galleryOpen.checked,
          postMode: f.postMode.value === 'auto' ? 'auto' : 'student',
          nameDisplay: ['nickname', 'number', 'none'].includes(f.nameDisplay.value) ? f.nameDisplay.value : 'nickname',
        },
        lumi: { ...lumi, minTurns, maxTurns },
        nicknameLocked: f.nicknameLocked.checked,
      })
    } catch (err) {
      console.error(err)
      showError('저장하지 못했어요. 인터넷 연결과 Firestore 보안 규칙을 확인해 주세요.')
      return false
    }
    ctx.notify(`「${cls.name}」 설정을 저장했어요.`)
    ctx.setLeaveGuard?.(null)
    await ctx.reloadClasses(cls.classCode) // 화면을 저장된 값으로 다시 그림
    return true
  }

  syncGallery()
}
