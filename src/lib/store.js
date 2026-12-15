// 데이터 읽기·쓰기는 모두 이 파일에서 합니다. (Firestore, 구조는 docs/데이터구조.md)
// - 루미 대화 기록(chat, turnCount, readyToWrite, flagged)은 서버 함수(lumi-chat)만 씀 → 여기서는 읽기만
//   (updateSession에 이 필드가 들어오면 막음)
// - 시각: 문서 필드는 serverTimestamp(), 배열 안(표시·대화)은 숫자(ms)
// - recordAt: [오늘]/[전체] 보기의 기준 시각 (sessions, gallery)
//   · 진행 중인 감상: 고칠 때마다 updatedAt과 함께 바뀜 (= 마지막 수정 시각)
//   · 감상을 마치면(status done) 그 시각(= timing.doneAt)에 멈춤 → 별표·고쳐 쓰기로는 바뀌지 않음
//   · gallery: 올릴 때 감상을 마친 시각을 복사

import {
  doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where, getDocs, onSnapshot,
  serverTimestamp, Timestamp, documentId, deleteField, orderBy, limit, startAfter, getCountFromServer,
} from 'firebase/firestore'
import { seoulDayStart } from './seoulDay.js'
import { DOING, isDoing } from './sessionState.js'
import { normalizeArtworkShow, showArtworkIds } from './showArtworks.js'
import { getDb, isFirebaseConfigured } from './firebase.js'
import { waitForUser, getStudentClaims } from './auth.js'
import { sessionMarks } from './marks.js'
import { callApi } from './api.js'

const db = () => getDb()
const ms = (ts) => ts?.toMillis?.() ?? (typeof ts === 'number' ? ts : 0)

/** 배열 안(표시 등)에 넣는 시각: 숫자(ms). 배열 안에는 serverTimestamp를 넣을 수 없음 */
export const now = () => Date.now()

/** 문서 필드에 넣는 시각: 서버 시각 */
export const stamp = () => serverTimestamp()

/** 숫자(ms) → Firestore 시각 */
export const fromMillis = (value) => Timestamp.fromMillis(value)

// ══ 교사 ══

/** teachers/{uid} 문서 (없으면 null → 가입 코드 화면). 문서는 서버 함수만 만듦 */
export async function getTeacher(uid) {
  const snap = await getDoc(doc(db(), 'teachers', uid))
  return snap.exists() ? { uid, ...snap.data() } : null
}

/** 내 반 목록 (만든 순서) */
export async function listMyClasses(teacherUid) {
  const snap = await getDocs(query(collection(db(), 'classes'), where('teacherUid', '==', teacherUid)))
  return snap.docs.map((d) => d.data()).sort((a, b) => ms(a.createdAt) - ms(b.createdAt))
}

/** 반 만들기 (docs/데이터구조.md 형식). 같은 반 코드가 이미 있으면 Firestore가 거절(permission-denied) */
export async function createClass({ classCode, name, gradeLevel, teacherUid }) {
  await setDoc(doc(db(), 'classes', classCode), {
    classCode,
    name,
    teacherUid,
    gradeLevel,
    artworkShow: { mode: 'selected', artworkIds: [], randomCount: 8, randomPool: 'all' },
    chooseMode: 'card',
    gallery: { open: true, postMode: 'student', nameDisplay: 'nickname' },
    lumi: { minTurns: 3, maxTurns: 7, connectTurns: 3 },
    studentCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
}

/** 반 보관하기 / 되살리기 (데이터는 그대로. 보관한 반은 학생이 들어올 수 없음 — student-login) */
export async function setClassArchived(classCode, archived) {
  await updateDoc(doc(db(), 'classes', classCode), {
    archived,
    archivedAt: archived ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  })
}

/** 반 삭제 확인 창: 지워질 개수 { students, sessions, gallery } (count 집계) */
export async function countClassData(classCode) {
  const count = async (name) => (await getCountFromServer(query(collection(db(), name), where('classCode', '==', classCode)))).data().count
  const [students, sessions, gallery] = await Promise.all([count('students'), count('sessions'), count('gallery')])
  return { students, sessions, gallery }
}

/** 반의 실제 학생 수 ([반 설정] "내 반"의 학생 n명) */
export async function countStudents(classCode) {
  return (await getCountFromServer(query(collection(db(), 'students'), where('classCode', '==', classCode)))).data().count
}

/** 학생 한 명의 감상 수·갤러리 글 수 ([학생] 탭 [− 학생 빼기] 확인 창) */
export async function countStudentData(classCode, studentUid) {
  const count = async (name) =>
    (await getCountFromServer(query(collection(db(), name), where('classCode', '==', classCode), where('studentUid', '==', studentUid)))).data().count
  const [sessions, gallery] = await Promise.all([count('sessions'), count('gallery')])
  return { sessions, gallery }
}

/** 교사: 선생님 메모 이름 { 학생uid: "이름" } (classes/{반}/private/roster, 교사만 읽고 씀. 학생·갤러리·OpenAI로 보내지 않음) */
export async function getRoster(classCode) {
  return (await getDoc(doc(db(), 'classes', classCode, 'private', 'roster'))).data() ?? {}
}

/** 교사: 메모 이름 저장. labels = { 학생uid: "이름" } — 빈 글자면 그 학생 메모 이름을 지움 */
export async function setRosterLabels(classCode, labels) {
  const data = Object.fromEntries(Object.entries(labels).map(([uid, name]) => [uid, name ? name : deleteField()]))
  await setDoc(doc(db(), 'classes', classCode, 'private', 'roster'), data, { merge: true })
}

/** 반 설정 저장 (작품 보여 주기 방식, 고르기 방식, 갤러리, 루미 대화 횟수). 예전 필드 artworkIds는 artworkShow로 옮기고 지움 */
/** 반 설정 저장 ([반 설정] 탭: 작품 고르기 화면·갤러리·별명·루미). 넘긴 값만 바꿈 */
export async function updateClassSettings(classCode, { artworkShow, chooseMode, gallery, lumi, nicknameLocked }) {
  const data = { updatedAt: serverTimestamp() }
  if (artworkShow !== undefined) Object.assign(data, showFields(artworkShow))
  if (chooseMode !== undefined) data.chooseMode = chooseMode
  if (gallery !== undefined) data.gallery = gallery
  if (lumi !== undefined) data.lumi = lumi
  if (nicknameLocked !== undefined) data.nicknameLocked = nicknameLocked
  await updateDoc(doc(db(), 'classes', classCode), data)
}

/** 학생에게 보여 줄 작품 저장 ([작품] 탭의 보여 주기 스위치·방식). classes.artworkShow 형식은 그대로 */
export async function updateArtworkShow(classCode, artworkShow) {
  await updateDoc(doc(db(), 'classes', classCode), { ...showFields(artworkShow), updatedAt: serverTimestamp() })
}

const showFields = (artworkShow) => ({
  artworkShow: normalizeArtworkShow({ artworkShow }),
  artworkIds: deleteField(), // 예전 형식(classes.artworkIds)은 지움
})

/** 반 학생 목록 (번호 순) */
export async function listStudents(classCode) {
  const snap = await getDocs(query(collection(db(), 'students'), where('classCode', '==', classCode)))
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => a.number - b.number)
}

// ══ 작품 라이브러리 (모든 교사가 함께 봄, 만든 교사만 수정) ══

const ARTWORK_FIELDS = [
  'title', 'titleKo', 'titleOriginal', 'artist', 'year', 'collection', 'imageUrl', 'thumbUrl', 'license', 'sourceUrl', 'credit',
  'cardCrop', 'focus', 'aiContext', 'aiContextDefault', 'intro', 'description', 'presetId', 'tags', 'region', 'note', 'frame',
  'replacedBy', // 겹치는 작품 정리로 교과서 명화 문서로 바꾼 예전 문서 (감상 기록 때문에 남김, 작품 목록에서는 숨김)
]

function pickArtworkFields(data) {
  return Object.fromEntries(ARTWORK_FIELDS.filter((k) => k in data).map((k) => [k, data[k]]))
}

export async function listArtworks() {
  const snap = await getDocs(collection(db(), 'artworks'))
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => ms(b.createdAt) - ms(a.createdAt))
}

/** 이 선생님이 추가한 작품 전체 (오래된 것부터) — 작품 보여 주기 "내 작품 전체" */
export async function listArtworksByOwner(ownerUid) {
  const snap = await getDocs(query(collection(db(), 'artworks'), where('ownerUid', '==', ownerUid)))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(a.createdAt) - ms(b.createdAt))
}

/** 여러 작품을 ID로 불러오기. 'in' 조건은 30개까지라 30개씩 나눠 부름. 받은 순서는 ids 순서, 지워진 작품은 빠짐 */
export async function listArtworksByIds(ids) {
  const unique = [...new Set(ids)].filter(Boolean)
  const chunks = []
  for (let i = 0; i < unique.length; i += 30) chunks.push(unique.slice(i, i + 30))
  const found = new Map()
  for (const part of await Promise.all(chunks.map((c) => getDocs(query(collection(db(), 'artworks'), where(documentId(), 'in', c)))))) {
    part.docs.forEach((d) => found.set(d.id, { id: d.id, ...d.data() }))
  }
  return ids.map((id) => found.get(id)).filter(Boolean)
}

export async function getArtwork(artworkId) {
  const snap = await getDoc(doc(db(), 'artworks', artworkId))
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

/** 작품 추가 → 새 문서 ID */
export async function createArtwork(data, ownerUid) {
  const ref = await addDoc(collection(db(), 'artworks'), {
    ...pickArtworkFields(data),
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  return ref.id
}

export async function updateArtwork(artworkId, data) {
  await updateDoc(doc(db(), 'artworks', artworkId), { ...pickArtworkFields(data), updatedAt: serverTimestamp() })
}

export async function deleteArtwork(artworkId) {
  await deleteDoc(doc(db(), 'artworks', artworkId))
}

// ══ 학생 ══

/**
 * 학생: 별명 정하기·바꾸기 (서버 /api/student-profile: 1~10자, 같은 반 중복, 금칙어·Moderation, 하루 3번)
 * @returns { nickname, left } left = 오늘 더 바꿀 수 있는 횟수
 */
export async function setNickname(nickname) {
  return callApi('student-profile', { action: 'setNickname', nickname })
}

/**
 * 지금 학생. 학생으로 로그인했으면 { uid, classCode, number, nickname, pinChanged }, 아니면 null
 * pinChanged === false 이면 아직 처음 비밀번호(1234) → 학생 홈에 PIN 바꾸기 안내 띠 (예전에 만든 학생은 값 없음)
 */
export async function getCurrentStudent() {
  if (!isFirebaseConfigured) return null
  const claims = await getStudentClaims(await waitForUser())
  if (!claims) return null
  const data = (await getDoc(doc(db(), 'students', claims.uid))).data() ?? {}
  return { ...claims, nickname: data.nickname ?? '', pinChanged: data.pinChanged }
}

/** 학생 화면들의 공통 문지기: 로그인 안 했으면 첫 화면. 통과하면 학생 정보 (1234여도 들어감, 결정사항 30) */
export async function requireReadyStudent() {
  const student = await getCurrentStudent()
  if (!student) {
    location.replace('/')
    return null
  }
  return student
}

export async function getClass(classCode) {
  const snap = await getDoc(doc(db(), 'classes', classCode))
  if (!snap.exists()) return null
  const data = snap.data()
  return {
    lumi: { minTurns: 3, maxTurns: 7, connectTurns: 3 },
    gallery: { open: false, postMode: 'student', nameDisplay: 'nickname' },
    chooseMode: 'card',
    ...data,
    artworkShow: normalizeArtworkShow(data), // 예전 artworkIds만 있는 반도 여기서 옮겨 읽음
  }
}

/**
 * 학생에게 보여 줄 작품 (반 설정 artworkShow + 학생 ID, 규칙은 showArtworks.js)
 * @returns { artworks, mode, sampled }  artworks는 보여 줄 순서대로, 지워진 작품은 빠짐
 */
export async function listShowArtworks(cls, studentUid) {
  const show = normalizeArtworkShow(cls)
  const needOwner = show.mode === 'all' || (show.mode === 'random' && show.randomPool === 'all')
  const owner = needOwner ? await listArtworksByOwner(cls.teacherUid) : []
  const { ids, mode, sampled } = showArtworkIds(cls, studentUid, { ownerArtworkIds: owner.map((a) => a.id) })
  const byId = new Map(owner.map((a) => [a.id, a]))
  const rest = ids.filter((id) => !byId.has(id))
  for (const a of await listArtworksByIds(rest)) byId.set(a.id, a)
  return { artworks: ids.map((id) => byId.get(id)).filter(Boolean), mode, sampled }
}

// ══ 감상 세션 ══

export async function getSession(sessionId) {
  const snap = await getDoc(doc(db(), 'sessions', sessionId))
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

/** 학생의 세션 목록 (최근 순). 정렬은 화면에서 → 복합 색인이 필요 없음 */
export async function listMySessions(studentUid) {
  const snap = await getDocs(query(collection(db(), 'sessions'), where('studentUid', '==', studentUid)))
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
  return list.sort((a, b) => ms(b.updatedAt) - ms(a.updatedAt))
}

/** 학생의 가장 최근 세션 */
export async function getLatestSession(studentUid) {
  return (await listMySessions(studentUid))[0] ?? null
}

/** 하는 중인 내 감상 (최근에 고친 순, 그만둔 dropped·마친 done은 빼고). 한 학생에 최대 5개 (MAX_DOING) */
export async function listDoingSessions(studentUid) {
  return (await listMySessions(studentUid)).filter(isDoing)
}

/** 하는 중인 가장 최근 감상 (홈의 [이어 하기]) */
export async function getOpenSession(studentUid) {
  return (await listDoingSessions(studentUid))[0] ?? null
}

/**
 * 세션 문서 지켜보기 (onSnapshot). 서버 함수가 루미 대화·상태를 바꾸면 바로 화면에 반영
 * @returns 지켜보기를 멈추는 함수
 */
export function watchSession(sessionId, onData, onError) {
  return onSnapshot(
    doc(db(), 'sessions', sessionId),
    (snap) => snap.exists() && onData({ id: snap.id, ...snap.data() }),
    (err) => {
      console.error(err)
      onError?.(err)
    },
  )
}

/** 새 세션 만들기. 루미 대화(chat, turnCount 등)는 서버만 쓰므로 여기서 넣지 않음 */
export async function createSession(data) {
  const ref = await addDoc(collection(db(), 'sessions'), { ...data, updatedAt: serverTimestamp(), recordAt: serverTimestamp() })
  return ref.id
}

/** 세션 일부 수정. patch 키에 'timing.readingAt'처럼 점 경로 사용 가능 */
const SERVER_ONLY = ['chat', 'turnCount', 'readyToWrite', 'flagged', 'teacherNote']

/**
 * @param opts.keepRecordAt true면 기준 시각(recordAt)을 그대로 둠 — 이미 마친 감상(별표, 고쳐 쓰기)
 */
export async function updateSession(sessionId, patch, { keepRecordAt = false } = {}) {
  const blocked = Object.keys(patch).filter((k) => SERVER_ONLY.includes(k.split('.')[0]))
  if (blocked.length) throw new Error(`브라우저에서 쓸 수 없는 필드예요: ${blocked.join(', ')}`)
  const data = { ...patch, updatedAt: serverTimestamp() }
  if (!keepRecordAt) data.recordAt = serverTimestamp()
  await updateDoc(doc(db(), 'sessions', sessionId), data)
}

/**
 * 학생: "가장 마음에 드는 감상" 별표. 하나만 고를 수 있어서 다른 감상의 별표는 끔
 * @param sessions 내 감상 목록 (지금 별표 상태를 알기 위해)
 */
export async function setFavorite(sessions, sessionId, on) {
  const writes = sessions
    .filter((s) => (s.id === sessionId ? !!s.favorite !== on : on && s.favorite))
    .map((s) => updateSession(s.id, { favorite: s.id === sessionId ? on : false }, { keepRecordAt: true }))
  await Promise.all(writes)
}

/**
 * 교사: 반의 모든 세션 지켜보기 (기록 확인 탭, 실시간)
 * 서버 시각이 아직 정해지지 않은 값은 예상 시각으로 받음
 * @returns 지켜보기를 멈추는 함수
 */
export function watchClassSessions(classCode, onData, onError) {
  return onSnapshot(
    query(collection(db(), 'sessions'), where('classCode', '==', classCode)),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }))),
    (err) => {
      console.error(err)
      onError?.(err)
    },
  )
}

/** 교사: 반의 모든 세션 한 번 읽기 (내보내기용) */
export async function listClassSessions(classCode) {
  const snap = await getDocs(query(collection(db(), 'sessions'), where('classCode', '==', classCode)))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

/** 교사 메모 (학생 화면에 안 보임). 보안 규칙상 교사는 teacherNote만 바꿀 수 있어 다른 필드는 함께 쓰지 않음 */
export async function setTeacherNote(sessionId, teacherNote) {
  await updateDoc(doc(db(), 'sessions', sessionId), { teacherNote })
}

// ══ 갤러리 ══

export async function isInGallery(sessionId) {
  try {
    return (await getDoc(doc(db(), 'gallery', sessionId))).exists()
  } catch (err) {
    // 아직 없는 문서는 보안 규칙상 읽기가 거절됨 → "올리지 않음"
    if (err?.code === 'permission-denied') return false
    throw err
  }
}

/**
 * 반 갤러리 목록 (최근 순)
 * - 학생: 숨기지 않은 글만 (보안 규칙이 hidden == false 조건을 요구하므로 쿼리에도 넣음)
 * - 교사: includeHidden으로 숨긴 글까지
 */
export async function listGallery(classCode, { includeHidden = false } = {}) {
  const filters = [where('classCode', '==', classCode)]
  if (!includeHidden) filters.push(where('hidden', '==', false))
  const snap = await getDocs(query(collection(db(), 'gallery'), ...filters))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.createdAt) - ms(a.createdAt))
}

/** 교사: 갤러리 글 숨기기 / 다시 보이기 */
export async function setGalleryHidden(galleryId, hidden) {
  await updateDoc(doc(db(), 'gallery', galleryId), { hidden, updatedAt: serverTimestamp() })
}

/**
 * 나의 갤러리 [✏️ 감상 고치기] 저장 (결정사항 8: 처음 완성본 finalEssay는 그대로)
 * - 고친 글은 sessions.revisions에 { text, note, at } 추가 → 지금 글 = 마지막 고친 글, 이전 글 = 처음 완성본 + 그 전 고친 글들
 *   (연구용 기록: 학생 화면에는 지금 글만, 교사 학생 기록 보기에 "고침 n번 · 이전 글 보기")
 * - editedAt(고친 시각), editCount(고친 횟수)
 * - notes: { 표시 id: 메모 } → 표시 메모만 바꿈 (모양·자리는 그대로)
 * - 갤러리에 올린 글이면 갤러리 글(finalEssay, 표시 메모)도 바로 바꿈 (revisedAt = "고쳐 씀")
 * @returns { inGallery, session }
 */
export async function editEssay(sessionId, { text, note = '', notes = null }) {
  const session = await getSession(sessionId)
  if (!session || session.status !== 'done') throw new Error('마친 감상만 고칠 수 있어요.')
  const patch = { editedAt: serverTimestamp(), editCount: (session.editCount ?? 0) + 1 }
  const textChanged = text.trim() !== latestEssay(session).trim()
  if (textChanged) patch.revisions = [...(session.revisions ?? []), { text, note, at: Date.now() }] // 배열 안 → 숫자(ms)
  let marks = null
  if (notes && Array.isArray(session.marks)) {
    marks = session.marks.map((m) => (m.id in notes ? { ...m, note: String(notes[m.id]).trim().slice(0, 60) } : m))
    if (JSON.stringify(marks) !== JSON.stringify(session.marks)) patch.marks = marks
    else marks = null
  }
  if (!patch.revisions && !patch.marks) return { inGallery: false, session, unchanged: true }
  await updateSession(sessionId, patch, { keepRecordAt: true })
  const gallery = await getMyGalleryDoc(sessionId)
  if (gallery) {
    await updateDoc(doc(db(), 'gallery', sessionId), {
      ...(patch.revisions ? { finalEssay: text, revisedAt: serverTimestamp() } : {}),
      ...(marks ? { marks: galleryMarks(marks) } : {}),
      updatedAt: serverTimestamp(),
    })
  }
  return { inGallery: !!gallery, session: await getSession(sessionId) }
}

/** 갤러리 카드에 겹쳐 그릴 표시 (메모 포함, 시각 등은 빼고) */
const galleryMarks = (marks) => marks.map(({ id, shape, points, center, bbox, place, note }) => ({ id, shape, points, center, bbox, place, note }))

/** 내 갤러리 글 (없거나 읽을 수 없으면 null) */
export async function getMyGalleryDoc(sessionId) {
  try {
    const snap = await getDoc(doc(db(), 'gallery', sessionId))
    return snap.exists() ? { id: snap.id, ...snap.data() } : null
  } catch (err) {
    if (err?.code === 'permission-denied') return null // 아직 없는 문서는 보안 규칙상 읽기가 거절됨
    throw err
  }
}

/** 학생: 내가 올린 갤러리 글 전부 → Map(세션 ID → 갤러리 문서). 숨긴 글(hidden)도 포함 */
export async function listMyGallery(studentUid) {
  const snap = await getDocs(query(collection(db(), 'gallery'), where('studentUid', '==', studentUid)))
  return new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]))
}

/** 교사: 한 학생의 갤러리 글 → Map(세션 ID → 갤러리 문서) */
export async function listStudentGallery(classCode, studentUid) {
  const snap = await getDocs(query(collection(db(), 'gallery'), where('classCode', '==', classCode), where('studentUid', '==', studentUid)))
  return new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]))
}

/** 학생: 갤러리에서 내리기 (문서를 지움, 언제든 다시 올릴 수 있음). 선생님이 숨긴 글은 보안 규칙상 못 내림 */
export async function unpostFromGallery(sessionId) {
  await deleteDoc(doc(db(), 'gallery', sessionId))
}

/** 감상의 최신 글 (고쳐 쓴 글이 있으면 마지막 고친 글, 없으면 처음 완성본) */
export const latestEssay = (session) => session?.revisions?.at(-1)?.text ?? session?.finalEssay ?? ''

/** 완성 감상을 갤러리에 복사해서 올림 (문서 ID = 세션 ID). 그림 위 표시(모양·번호·메모)도 함께 → 갤러리 카드에 겹쳐 그림 */
export async function postToGallery(session, student) {
  if (session.status !== 'done') throw new Error('완성한 감상만 올릴 수 있어요.')
  const revised = (session.revisions ?? []).length > 0
  await setDoc(doc(db(), 'gallery', session.id), {
    ...(revised ? { revisedAt: serverTimestamp() } : {}),
    classCode: session.classCode,
    studentUid: session.studentUid,
    number: session.number,
    nickname: student.nickname ?? '',
    artworkId: session.artworkId,
    finalEssay: latestEssay(session), // 고친 글이 있으면 지금 글
    // [오늘]/[전체] 기준: 감상을 마친 시각 (화면에 아직 서버 시각이 없으면 지금)
    recordAt: session.timing?.doneAt?.toMillis ? session.timing.doneAt : serverTimestamp(),
    marks: galleryMarks(sessionMarks(session)),
    hidden: false,
    stickers: {},
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
}

// ══ [오늘]/[전체] 보기: 기준 시각 recordAt, 30개씩 (limit + startAfter), 개수는 count() 집계 ══
// 필요한 복합 색인: firestore.indexes.json

/** 한국 시간 오늘 0시 이후 조건 */
const todayFilter = () => where('recordAt', '>=', Timestamp.fromMillis(seoulDayStart()))

/**
 * 한 페이지 불러오기
 * @param filters 같음 조건들 (where)
 * @param opts.today 오늘만
 * @param opts.after 앞 페이지의 마지막 문서 (cursor)
 * @returns { items, cursor, hasMore }
 */
async function pageOf(name, filters, { today = false, after = null, size = 30 } = {}) {
  const parts = [...filters, ...(today ? [todayFilter()] : []), orderBy('recordAt', 'desc'), ...(after ? [startAfter(after)] : []), limit(size)]
  const snap = await getDocs(query(collection(db(), name), ...parts))
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    cursor: snap.docs.at(-1) ?? after,
    hasMore: snap.size === size,
  }
}

/** 개수 { today, all } (count 집계 쿼리 두 번) */
async function countsOf(name, filters) {
  const [t, a] = await Promise.all([
    // orderBy desc를 붙여야 목록과 같은 색인(recordAt 내림차순)을 씀 (없으면 오름차순 색인을 찾음)
    getCountFromServer(query(collection(db(), name), ...filters, todayFilter(), orderBy('recordAt', 'desc'))),
    getCountFromServer(query(collection(db(), name), ...filters)),
  ])
  return { today: t.data().count, all: a.data().count }
}

// 나의 갤러리·개수는 마친 감상(done)만. 하는 중인 감상은 ① 고르기의 "하던 감상" 줄에서 이어 함
const mySessionFilters = (studentUid) => [where('studentUid', '==', studentUid), where('status', '==', 'done')]
const galleryFilters = (classCode) => [where('classCode', '==', classCode), where('hidden', '==', false)]
const classSessionFilters = (classCode, studentUid) => [
  where('classCode', '==', classCode),
  ...(studentUid ? [where('studentUid', '==', studentUid)] : []),
]

/** 학생: 내 감상 한 페이지 (최신순) */
export const pageMySessions = (studentUid, opts) => pageOf('sessions', mySessionFilters(studentUid), opts)
export const countMySessions = (studentUid) => countsOf('sessions', mySessionFilters(studentUid))

/** 우리 반 갤러리 한 페이지 (숨기지 않은 글, 최신순) */
export const pageGallery = (classCode, opts) => pageOf('gallery', galleryFilters(classCode), opts)
export const countGallery = (classCode) => countsOf('gallery', galleryFilters(classCode))

/** 교사: 반 전체(또는 한 학생) 감상 한 페이지. doneOnly = 마친 감상만 (학생의 "나의 갤러리") */
export const pageClassSessions = (classCode, { studentUid = null, doneOnly = false, ...opts } = {}) =>
  pageOf('sessions', [...classSessionFilters(classCode, studentUid), ...(doneOnly ? [where('status', '==', 'done')] : [])], opts)
// 개수는 마친 감상(done)만
export const countClassSessions = (classCode, studentUid = null) =>
  countsOf('sessions', [...classSessionFilters(classCode, studentUid), where('status', '==', 'done')])

/** 교사: 반 학생들의 하는 중인 감상 실시간 (학생마다 "하는 중 n개") */
export function watchClassDoing(classCode, onData, onError) {
  return onSnapshot(
    query(collection(db(), 'sessions'), where('classCode', '==', classCode), where('status', 'in', DOING)),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => {
      console.error(err)
      onError?.(err)
    },
  )
}

/** 교사: 오늘 반 감상 실시간 (현황표) */
export function watchClassSessionsToday(classCode, onData, onError) {
  return onSnapshot(
    query(collection(db(), 'sessions'), where('classCode', '==', classCode), todayFilter(), orderBy('recordAt', 'desc')),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => {
      console.error(err)
      onError?.(err)
    },
  )
}
