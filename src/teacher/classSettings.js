// [반 설정] 안의 "지금 고른 반" 설정 (기능명세 5-2)
// - 학생에게 보여 줄 작품(고르기·카드 순서·보여 주기 방식)은 [작품] 탭 > 우리 반에 보여 줄 작품으로 옮김 → 여기는 링크 한 줄
// - 작품 고르기 화면(카드만 / 카드+전체 목록), 우리 반 갤러리, 루미 대화 횟수
// - 저장은 아래쪽 저장 막대 (바꾸면 "저장하지 않은 변경이 있어요" → [저장])
import { esc } from '../lib/dom.js'
import { updateClassSettings } from '../lib/store.js'
import { normalizeArtworkShow, MAX_CARDS } from '../lib/showArtworks.js'
import { createSaveBar } from '../components/saveBar.js'
import { confirmBox } from '../components/confirmBox.js'

// 보안 규칙(firestore.rules)이 "루미와 3번 이상"을 요구하므로 최소는 3 아래로 내릴 수 없음
const MIN_TURNS_FLOOR = 3
const MAX_TURNS_CEIL = 10

const radio = (name, value, checked, label) =>
  `<label class="choice__item"><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''}><span>${label}</span></label>`

const SHOW_LABEL = { selected: '고른 작품만', all: '내 작품 전체', random: '무작위' }

export async function renderClassSettings(host, ctx) {
  const cls = ctx.currentClass
  if (!cls) {
    host.innerHTML = ''
    return
  }

  const show = normalizeArtworkShow(cls)
  const showNow =
    show.mode === 'random'
      ? `무작위 ${show.randomCount}점`
      : show.mode === 'all'
        ? SHOW_LABEL.all
        : `${SHOW_LABEL.selected} ${show.artworkIds.length}점`
  const gallery = { open: true, postMode: 'student', nameDisplay: 'nickname', ...(cls.gallery ?? {}) }
  const lumi = { minTurns: 3, maxTurns: 7, connectTurns: 3, ...(cls.lumi ?? {}) }

  host.innerHTML = `
    <section class="section">
      <h3>「${esc(cls.name)}」 설정 <span class="sub mono">${esc(cls.classCode)} · ${esc(cls.gradeLevel)}학년</span></h3>
      <form class="form form--wide" data-form novalidate>

        <div class="field">
          <span class="field__label">학생에게 보여 줄 작품</span>
          <p class="to-artworks">
            <button type="button" class="link-btn" data-to-artworks>학생에게 보여 줄 작품은 [작품] 탭에서 골라요 →</button>
            <span class="sub">(지금: ${esc(showNow)})</span>
          </p>
        </div>

        <fieldset class="field">
          <legend>작품 고르기 화면</legend>
          <div class="choice">
            ${radio('chooseMode', 'card', cls.chooseMode !== 'card_and_list', '카드만')}
            ${radio('chooseMode', 'card_and_list', cls.chooseMode === 'card_and_list', '카드 + 전체 목록')}
          </div>
          <p class="help">카드는 그림의 일부분만 보여 줘요(한 번에 ${MAX_CARDS}장). 보여 줄 작품이 ${MAX_CARDS}점보다 많으면
            [다른 카드 ${MAX_CARDS}장 보기]와 [전체 목록에서 고르기]가 저절로 나와요.</p>
        </fieldset>

        <fieldset class="field">
          <legend>우리 반 갤러리</legend>
          <label class="check"><input type="checkbox" name="galleryOpen" ${gallery.open ? 'checked' : ''}> 갤러리 열기</label>
          <div class="sub-fields" data-gallery-more>
            <p class="field__label">올리기 방식</p>
            <div class="choice">
              ${radio('postMode', 'student', gallery.postMode !== 'auto', '학생이 올릴지 고르기')}
              ${radio('postMode', 'auto', gallery.postMode === 'auto', '완성하면 바로 올리기')}
            </div>
            <p class="field__label">이름 표시</p>
            <div class="choice">
              ${radio('nameDisplay', 'nickname', gallery.nameDisplay === 'nickname', '별명')}
              ${radio('nameDisplay', 'number', gallery.nameDisplay === 'number', '번호')}
              ${radio('nameDisplay', 'none', gallery.nameDisplay === 'none', '표시 안 함')}
            </div>
          </div>
        </fieldset>

        <fieldset class="field">
          <legend>루미 대화 횟수 <span class="sub">(학생이 말하는 횟수)</span></legend>
          <div class="row">
            <label for="cs-min">최소</label>
            <input id="cs-min" class="num-input" name="minTurns" type="number" inputmode="numeric" min="${MIN_TURNS_FLOOR}" max="${MAX_TURNS_CEIL}" value="${esc(lumi.minTurns)}" />
            <span>번</span>
            <label for="cs-max">최대</label>
            <input id="cs-max" class="num-input" name="maxTurns" type="number" inputmode="numeric" min="${MIN_TURNS_FLOOR}" max="${MAX_TURNS_CEIL}" value="${esc(lumi.maxTurns)}" />
            <span>번</span>
          </div>
          <p class="help">최소 횟수를 넘기면 "첫 감상 쓰러 가기" 버튼이 눌러지고, 최대 횟수가 되면 루미가 대화를 마무리해요.
            최소는 ${MIN_TURNS_FLOOR}번 이상, 최대는 ${MAX_TURNS_CEIL}번까지예요.</p>
        </fieldset>

        <p class="form-error" data-error role="alert" hidden></p>
      </form>
      <div data-savebar></div>
    </section>`

  const $ = (sel) => host.querySelector(sel)
  const form = $('[data-form]')
  const f = form.elements
  const error = $('[data-error]')
  const showError = (msg, field) => {
    error.textContent = msg || ''
    error.hidden = !msg
    field?.focus()
  }

  const bar = createSaveBar($('[data-savebar]'), {
    label: '설정 저장',
    onSave: save,
    onReset: () => {
      form.reset() // 처음 그린 값(=저장된 값)으로
      showError('')
      $('[data-gallery-more]').hidden = !f.galleryOpen.checked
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
    $('[data-gallery-more]').hidden = !f.galleryOpen.checked
  })
  form.addEventListener('submit', (e) => e.preventDefault()) // Enter로 저장되지 않게 (저장은 아래 막대)
  $('[data-to-artworks]').addEventListener('click', () => ctx.openTab?.('tab-artworks'))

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

  $('[data-gallery-more]').hidden = !gallery.open
}
