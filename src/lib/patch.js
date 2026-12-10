// 'timing.lookingAt' 같은 점 경로도 받는 부분 수정 (Firestore update와 같은 방식)
export function applyPatch(target, patch) {
  for (const [path, value] of Object.entries(patch)) {
    const keys = path.split('.')
    let obj = target
    for (const k of keys.slice(0, -1)) {
      if (typeof obj[k] !== 'object' || obj[k] === null) obj[k] = {}
      obj = obj[k]
    }
    obj[keys.at(-1)] = value
  }
  return target
}
