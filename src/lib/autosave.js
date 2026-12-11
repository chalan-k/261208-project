// 자동 저장
// - 입력이 멈춘 뒤 2초가 지나면 모아 둔 변경을 한 번에 저장
// - 저장이 끝나기 전의 변경은 이 기기(localStorage)에 임시 보관 → 인터넷이 끊기거나 창이 닫혀도 사라지지 않음
// - 인터넷이 다시 연결되면(online) 바로 저장, 실패하면 잠시 뒤 다시 시도
// - 같은 세션을 다시 열면 restore()로 보관해 둔 변경을 되살려 저장
//
// queue({ pins: [...] })로 쌓고, 단계가 바뀌거나 창을 닫을 때는 flush()로 바로 저장
// patch 값은 JSON으로 보관할 수 있는 값만 (serverTimestamp 같은 특수 값은 넣지 않기)

const PREFIX = 'gcn:pending:'
const WRITE_TIMEOUT = 15000
const RETRY_DELAY = 5000

function readBackup(id) {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + id)) || {}
  } catch {
    return {}
  }
}

/**
 * 이 기기에 보관한 임시 저장 글을 모두 지움 (로그아웃·다른 사람으로 들어가기 때, 공용 크롬북)
 * 서버에 이미 저장된 글은 그대로 남음
 */
export function clearLocalDrafts() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key?.startsWith('gcn:')) localStorage.removeItem(key)
    }
  } catch {
    // 저장소를 쓸 수 없는 환경: 지울 것도 없음
  }
}

function writeBackup(id, patch) {
  try {
    if (Object.keys(patch).length) localStorage.setItem(PREFIX + id, JSON.stringify(patch))
    else localStorage.removeItem(PREFIX + id)
  } catch {
    // 저장 공간이 꽉 찬 경우 등: 메모리에는 남아 있으므로 그대로 진행
  }
}

function withTimeout(promise, ms) {
  let t
  return Promise.race([
    promise,
    new Promise((_, reject) => (t = setTimeout(() => reject(new Error('저장 시간 초과')), ms))),
  ]).finally(() => clearTimeout(t))
}

/**
 * @param write (id, patch) => Promise  실제 저장
 * @param onState ('dirty'|'saving'|'saved'|'offline'|'error') => void
 */
export function createAutosave(write, { delay = 2000, onState = () => {} } = {}) {
  let id = null // 지금 저장하는 대상(세션 ID)
  let pending = {} // 아직 보내지 않은 변경
  let inflight = {} // 보내는 중인 변경
  let timer = null
  let retryTimer = null
  let running = Promise.resolve()

  const backup = () => id && writeBackup(id, { ...inflight, ...pending })

  function flush() {
    clearTimeout(timer)
    timer = null
    running = running.then(sendPending)
    return running
  }

  async function sendPending() {
    if (!id || !Object.keys(pending).length) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      onState('offline') // 다시 연결되면 online 이벤트에서 저장
      return
    }
    const target = id
    inflight = pending
    pending = {}
    onState('saving')
    try {
      await withTimeout(write(target, inflight), WRITE_TIMEOUT)
      inflight = {}
      backup()
      onState(Object.keys(pending).length ? 'dirty' : 'saved')
    } catch (err) {
      console.error(err)
      if (err?.code === 'permission-denied') {
        // 보안 규칙이 거절한 변경(예: 이미 다음 단계로 넘어간 뒤의 첫 감상)은 다시 보내도 계속 거절됨 → 버림
        inflight = {}
        backup()
        onState(Object.keys(pending).length ? 'dirty' : 'saved')
        return
      }
      pending = { ...inflight, ...pending } // 보내지 못한 변경을 되돌려 놓고
      inflight = {}
      backup()
      onState(navigator.onLine === false ? 'offline' : 'error')
      clearTimeout(retryTimer)
      retryTimer = setTimeout(flush, RETRY_DELAY) // 잠시 뒤 다시 시도
    }
  }

  function queue(patch) {
    if (!id) return
    Object.assign(pending, patch)
    backup()
    onState(navigator.onLine === false ? 'offline' : 'dirty')
    clearTimeout(timer)
    timer = setTimeout(flush, delay)
  }

  window.addEventListener('online', () => flush())
  window.addEventListener('offline', () => {
    if (Object.keys(pending).length || Object.keys(inflight).length) onState('offline')
  })

  return {
    queue,
    flush,
    /** 저장 대상(세션)을 바꿈. 이전 대상의 변경은 먼저 저장 */
    async setTarget(nextId) {
      if (nextId === id) return
      await flush()
      id = nextId
      pending = {}
      inflight = {}
    },
    /** 이 기기에 보관돼 있던 변경을 꺼내 다시 저장할 목록에 넣음 → 화면에 반영할 patch를 돌려줌 */
    restore() {
      if (!id) return {}
      const saved = readBackup(id)
      if (Object.keys(saved).length) {
        Object.assign(pending, saved, pending)
        flush()
      }
      return saved
    },
    /** 아직 서버에 반영되지 않은 변경 (서버에서 온 최신 문서 위에 덮어 화면에 보여 줄 때) */
    unsaved: () => ({ ...inflight, ...pending }),
    hasUnsaved: () => Object.keys(pending).length + Object.keys(inflight).length > 0,
    /** 그만 저장 (로그아웃할 때): 남은 변경을 버리고, 이 뒤로는 보내지도 보관하지도 않음 */
    stop() {
      // id가 없으면 queue·sendPending·backup이 모두 아무 일도 하지 않음
      clearTimeout(timer)
      clearTimeout(retryTimer)
      pending = {}
      inflight = {}
      id = null
    },
  }
}
