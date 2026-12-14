// 화면 위 막대: 로고(각자의 첫 화면으로) + 오른쪽 위 계정(누구인지 | 끝내기·로그아웃)
//
// 로고: 로그인은 그대로 두고
//   학생 → /student.html(홈)   교사 → /teacher.html(첫 탭)   로그인 안 함 → /(index.html)
//   ※ 예전에는 로고가 모두 "/"로 가서, index.html이 로그인 상태를 보지 않고 늘 로그인 첫 화면을 보여 줬음
//     (실제로 로그아웃되지는 않았지만 그렇게 보였고, 거기서 다시 학생 입장을 하면 그때 로그아웃됐음)
// 계정: 학생 "3번 별명 | [내 정보] [끝내기]", 교사 "○○ 선생님 | 로그아웃"
//   [내 정보]: 번호·별명 보기 + PIN 바꾸기 (src/components/myInfo.js). bar.openMyInfo({ pin: true })로 바로 PIN 바꾸기
//   → 화면 안 확인 상자 → (저장 안 된 글이 있으면 먼저 저장) → 로그아웃 → 이 기기의 임시 저장 글 지움 → index.html
//
// 쓰는 법 (각 페이지):
//   const bar = await initTopbar({ who, onLogo, beforeLogout })
//   - who: 이미 알고 있으면 넘김 (없으면 여기서 알아냄)
//   - onLogo(): 로고를 눌렀을 때 이 페이지가 직접 처리 (예: 학생 활동 중 저장 → 확인 상자 → 홈)
//   - beforeLogout(): 로그아웃 전에 저장. false를 돌려주면 로그아웃을 멈춤
//   - bar.refresh(who): 로그인 상태가 바뀌었을 때(교사 화면의 구글 로그인 등)
import { isFirebaseConfigured } from '../lib/firebase.js'
import { waitForUser, getStudentClaims, signOutUser } from '../lib/auth.js'
import { clearLocalDrafts } from '../lib/autosave.js'
import { esc } from '../lib/dom.js'
import { confirmBox } from './confirmBox.js'

export const TEACHER_TAB_KEY = 'gcn:teacherTab' // teacher.js와 같은 값 (첫 탭으로 가려면 지움)

/**
 * 지금 로그인한 사람
 * @returns {Promise<null | { role: 'student', uid, classCode, number, nickname } | { role: 'teacher', uid, name }>}
 */
export async function whoAmI() {
  if (!isFirebaseConfigured) return null
  const user = await waitForUser()
  if (!user) return null
  const claims = await getStudentClaims(user)
  if (claims) {
    // 별명은 학생 문서에 있음 (store를 불러오면 Firestore 전체가 딸려 오므로 필요할 때만)
    const { getCurrentStudent } = await import('../lib/store.js')
    const s = await getCurrentStudent().catch(() => null)
    return { role: 'student', ...claims, nickname: s?.nickname ?? '', pinChanged: s?.pinChanged }
  }
  return { role: 'teacher', uid: user.uid, name: user.displayName || user.email || '' }
}

export function homeOf(who) {
  if (who?.role === 'student') return '/student.html'
  if (who?.role === 'teacher') return '/teacher.html'
  return '/'
}

/** 각자의 첫 화면으로 (교사는 첫 탭) */
export function goHomeOf(who) {
  if (who?.role === 'teacher') sessionStorage.removeItem(TEACHER_TAB_KEY)
  location.href = homeOf(who)
}

/** 로그아웃: 로그인 정리 + 이 기기의 임시 저장 글·탭 정보 지우기 → 첫 화면 */
export async function logoutAndLeave() {
  if (isFirebaseConfigured) await signOutUser().catch((e) => console.error(e))
  clearLocalDrafts()
  sessionStorage.clear()
  location.replace('/')
}

const LOGOUT_TEXT = {
  student: {
    button: '끝내기',
    title: '정말 끝낼까요?',
    message: '다음에는 반 코드, 번호, 비밀번호로 다시 들어와요.',
    ok: '끝내기',
  },
  teacher: {
    button: '로그아웃',
    title: '로그아웃할까요?',
    message: '다음에는 구글 계정으로 다시 로그인해요.',
    ok: '로그아웃',
  },
}

function whoLabel(who) {
  if (who.role === 'student') return `${who.number}번${who.nickname ? ` ${who.nickname}` : ''}`
  return who.name ? `${who.name} 선생님` : '선생님'
}

export async function initTopbar({ who, onLogo, beforeLogout } = {}) {
  const brand = document.querySelector('.topbar .brand')
  const account = document.querySelector('#account')
  let current = who === undefined ? await whoAmI().catch(() => null) : who
  let busy = false

  function render() {
    if (brand) brand.href = homeOf(current)
    if (!account) return
    account.hidden = !current
    if (!current) {
      account.innerHTML = ''
      return
    }
    const text = LOGOUT_TEXT[current.role]
    account.innerHTML = `
      <span class="account__who">${esc(whoLabel(current))}</span>
      <span class="account__sep" aria-hidden="true">|</span>
      ${current.role === 'student' ? '<button type="button" class="nbtn account__info" data-myinfo>내 정보</button>' : ''}
      <button type="button" class="nbtn account__out" data-logout>${text.button}</button>`
  }

  brand?.addEventListener('click', async (e) => {
    // 새 탭으로 열기(Ctrl·가운데 클릭)는 그대로
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    if (onLogo) return onLogo(current)
    goHomeOf(current)
  })

  async function openMyInfo(opts) {
    if (current?.role !== 'student') return
    const { openMyInfo: open } = await import('./myInfo.js')
    await open(current, opts)
    render() // 별명을 바꿨으면 "3번 새 별명"
  }

  account?.addEventListener('click', async (e) => {
    if (e.target.closest('[data-myinfo]')) return openMyInfo()
    const btn = e.target.closest('[data-logout]')
    if (!btn || busy || !current) return
    const text = LOGOUT_TEXT[current.role]
    if (!(await confirmBox({ title: text.title, message: text.message, ok: text.ok }))) return
    busy = true
    btn.disabled = true
    btn.textContent = '정리하는 중…'
    try {
      if (beforeLogout && (await beforeLogout()) === false) {
        busy = false
        btn.disabled = false
        btn.textContent = text.button
        return
      }
    } catch (err) {
      console.error(err)
    }
    await logoutAndLeave()
  })

  // [내 정보]에서 별명을 바꾸면 바로 "3번 새 별명"
  window.addEventListener('nickname-changed', (e) => {
    if (current?.role !== 'student') return
    current.nickname = e.detail
    render()
  })

  render()
  return {
    get who() {
      return current
    },
    refresh(next) {
      current = next
      render()
    },
    /** 학생 [내 정보] 창 열기 (opts.pin: PIN 바꾸기를 펼친 채로) */
    openMyInfo,
  }
}
