// 보안 규칙 점검: 앱 코드(src/lib/store.js)가 하는 Firestore 읽기·쓰기를
// "게시된 실제 규칙"에서 교사·학생으로 하나씩 해 보고 허용/거절을 확인합니다.
//
// 사용법 (프로젝트 폴더에서, .env.local과 service-account 값이 있어야 함):
//   node scripts/check-rules.mjs --probe   ← 읽기만: 규칙이 게시돼 있는지 확인 (데이터를 쓰지 않음)
//   node scripts/check-rules.mjs           ← 전체 점검: 시험용 데이터(ZZRT…)를 만들고 끝나면 모두 지움
//
// - 교사·학생 로그인은 서비스 계정으로 만든 시험용 토큰을 씀 (실제 사람 계정은 건드리지 않음)
// - "허용되어야 함" 항목과 "거절되어야 함" 항목을 모두 봄
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'

// ── .env.local 읽기
for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, '')
}

const { initializeApp, deleteApp } = await import('firebase/app')
const { getAuth, signInWithCustomToken } = await import('firebase/auth')
const fs = await import('firebase/firestore')
const { db: adminDb, adminAuth } = await import('../netlify/lib/admin.mjs')

const config = {
  apiKey: process.env.VITE_FIREBASE_API_KEY,
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.VITE_FIREBASE_PROJECT_ID,
  appId: process.env.VITE_FIREBASE_APP_ID,
}

const results = []
async function expect(label, shouldAllow, fn) {
  try {
    await fn()
    results.push({ label, shouldAllow, got: 'allowed', ok: shouldAllow })
  } catch (e) {
    const denied = e?.code === 'permission-denied'
    results.push({ label, shouldAllow, got: denied ? 'denied' : `error: ${e?.code ?? e?.message}`, ok: !shouldAllow && denied })
  }
}
function report() {
  const bad = results.filter((r) => !r.ok)
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  [${r.shouldAllow ? '허용' : '거절'}되어야 함 → ${r.got}]  ${r.label}`)
  console.log(`\n${results.length - bad.length} / ${results.length} 통과`)
  return bad.length
}

async function clientAs(name, token) {
  const app = initializeApp(config, name)
  if (token) await signInWithCustomToken(getAuth(app), token)
  return { app, db: fs.getFirestore(app) }
}

// ══ 1) 읽기만: 규칙이 게시돼 있는지 ══
const anon = await clientAs('anon', null)
await expect('로그인 없이 teachers 읽기', false, () => fs.getDocs(fs.query(fs.collection(anon.db, 'teachers'), fs.limit(1))))
await expect('로그인 없이 artworks 읽기', false, () => fs.getDocs(fs.query(fs.collection(anon.db, 'artworks'), fs.limit(1))))
await deleteApp(anon.app)
if (process.argv.includes('--probe')) {
  const bad = report()
  if (bad) console.log('\n→ 로그인 없이 읽혔어요. Firestore가 아직 "테스트 모드"이거나 규칙이 게시되지 않았어요. firestore.rules를 콘솔에 게시해 주세요.')
  process.exit(bad ? 1 : 0)
}
if (results.some((r) => !r.ok)) {
  report()
  console.log('\n→ 규칙이 게시되지 않은 것 같아 전체 점검을 멈춰요. firestore.rules를 먼저 게시해 주세요.')
  process.exit(1)
}

// ══ 2) 전체 점검 ══
const CODE = 'ZZRT' + randomBytes(2).toString('hex').toUpperCase().replace(/[^A-Z0-9]/g, 'A')
const T_UID = `zzrt-teacher-${CODE}`
const OTHER_T = `zzrt-other-${CODE}`
const S_UID = `${CODE}_01`
const created = { docs: [], users: [T_UID, OTHER_T, S_UID] }
const track = (path) => created.docs.push(path)

try {
  // 서버 함수가 하는 일(관리자 권한)로 준비: 교사 등록, 학생 만들기
  await adminDb.doc(`teachers/${T_UID}`).set({ displayName: '규칙 점검', createdAt: new Date() }); track(`teachers/${T_UID}`)
  await adminDb.doc(`teachers/${OTHER_T}`).set({ displayName: '다른 선생님', createdAt: new Date() }); track(`teachers/${OTHER_T}`)

  const teacher = await clientAs('teacher', await adminAuth.createCustomToken(T_UID))
  const other = await clientAs('other', await adminAuth.createCustomToken(OTHER_T))
  const t = teacher.db
  const { doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where, serverTimestamp, Timestamp } = fs

  // ── 교사
  await expect('교사: 내 teachers 문서 읽기 (getTeacher)', true, () => getDoc(doc(t, 'teachers', T_UID)))
  await expect('교사: 반 만들기 (createClass)', true, async () => {
    await setDoc(doc(t, 'classes', CODE), {
      classCode: CODE, name: '규칙 점검 반', teacherUid: T_UID, gradeLevel: 4, artworkShow: { mode: 'selected', artworkIds: [], randomCount: 8, randomPool: 'all' }, chooseMode: 'card',
      gallery: { open: true, postMode: 'student', nameDisplay: 'nickname' }, lumi: { minTurns: 3, maxTurns: 7, connectTurns: 3 },
      studentCount: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    })
    track(`classes/${CODE}`)
  })
  await expect('교사: 내 반 목록 쿼리 (listMyClasses)', true, () => getDocs(query(collection(t, 'classes'), where('teacherUid', '==', T_UID))))
  await expect('교사: 반 읽기 (getClass, 갤러리 교사 보기)', true, () => getDoc(doc(t, 'classes', CODE)))
  let artworkId
  await expect('교사: 작품 추가 (createArtwork)', true, async () => {
    const ref = await addDoc(collection(t, 'artworks'), {
      title: '점검용', artist: '점검', imageUrl: 'https://example.com/a.jpg', license: 'Public Domain', sourceUrl: 'https://example.com',
      cardCrop: { x: 0.3, y: 0.3, w: 0.3, h: 0.3 }, aiContext: '', intro: { g34: '소개', g56: '', reviewed: { g34: true, g56: false } },
      ownerUid: T_UID, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    })
    artworkId = ref.id
    track(`artworks/${artworkId}`)
  })
  await expect('교사: 작품 목록 (listArtworks)', true, () => getDocs(collection(t, 'artworks')))
  await expect('교사: 내 작품 고치기 (updateArtwork)', true, () => updateDoc(doc(t, 'artworks', artworkId), { title: '점검용2', updatedAt: serverTimestamp() }))
  await expect('다른 교사: 남의 작품 고치기', false, () => updateDoc(doc(other.db, 'artworks', artworkId), { title: 'x' }))
  await expect('교사: 반 설정 저장 (updateClassSettings, artworkShow + 예전 artworkIds 지우기)', true, () => updateDoc(doc(t, 'classes', CODE), {
    artworkShow: { mode: 'random', artworkIds: [artworkId], randomCount: 5, randomPool: 'all' }, artworkIds: fs.deleteField(), chooseMode: 'card_and_list', gallery: { open: true, postMode: 'student', nameDisplay: 'nickname' },
    lumi: { minTurns: 3, maxTurns: 7, connectTurns: 3 }, updatedAt: serverTimestamp(),
  }))
  await expect('다른 교사: 남의 반 설정 바꾸기', false, () => updateDoc(doc(other.db, 'classes', CODE), { name: 'x' }))
  await expect('교사: 반 보관하기 (archiveClass)', true, () => updateDoc(doc(t, 'classes', CODE), { archived: true, archivedAt: serverTimestamp() }))
  await expect('교사: 반 되살리기 (unarchiveClass)', true, () => updateDoc(doc(t, 'classes', CODE), { archived: false, archivedAt: null }))
  await expect('교사: 지우는 중 표시(deleting) 직접 바꾸기', false, () => updateDoc(doc(t, 'classes', CODE), { deleting: true }))
  await expect('교사: 반 문서를 브라우저에서 직접 지우기 (삭제는 서버 함수 deleteClass만)', false, () => deleteDoc(doc(t, 'classes', CODE)))

  // 서버 함수(teacher createStudents)가 하는 일
  await adminDb.doc(`students/${S_UID}`).set({ classCode: CODE, number: 1, nickname: '', active: true, pinChanged: false, locked: false, lockedUntil: null, createdAt: new Date() }); track(`students/${S_UID}`)
  await adminDb.doc(`studentSecrets/${S_UID}`).set({ pinHash: 'x', pinSalt: 'x', failedCount: 0, lockedUntil: null }); track(`studentSecrets/${S_UID}`)

  await expect('교사: 반 학생 목록 쿼리 (listStudents)', true, () => getDocs(query(collection(t, 'students'), where('classCode', '==', CODE))))
  await expect('교사: 학생 사용 중지를 브라우저에서 직접 (지금은 서버 함수 bulk가 함)', true, () => updateDoc(doc(t, 'students', S_UID), { active: true }))
  await expect('교사: 잠김 표시(locked) 직접 바꾸기', false, () => updateDoc(doc(t, 'students', S_UID), { locked: true }))
  await expect('교사: 학생 문서를 브라우저에서 직접 지우기 (삭제는 서버 함수 deleteClass만)', false, () => deleteDoc(doc(t, 'students', S_UID)))
  await expect('교사: 잠김 시각(lockedUntil) 직접 바꾸기', false, () => updateDoc(doc(t, 'students', S_UID), { lockedUntil: new Date() }))
  await expect('교사: 비밀번호 상태(pinChanged) 직접 바꾸기', false, () => updateDoc(doc(t, 'students', S_UID), { pinChanged: true }))
  await expect('다른 교사: 남의 반 학생 목록', false, () => getDocs(query(collection(other.db, 'students'), where('classCode', '==', CODE))))
  await expect('교사: studentSecrets 읽기', false, () => getDoc(doc(t, 'studentSecrets', S_UID)))
  await expect('교사: 별명을 브라우저에서 직접 바꾸기 (서버 함수 teacher setNickname만)', false, () => updateDoc(doc(t, 'students', S_UID), { nickname: '직접' }))
  // 선생님 메모 이름 (classes/{반}/private/roster)
  await expect('교사: 메모 이름 저장 (setRosterLabels)', true, async () => {
    await setDoc(doc(t, 'classes', CODE, 'private', 'roster'), { [S_UID]: '메모' }, { merge: true })
    track(`classes/${CODE}/private/roster`)
  })
  await expect('교사: 메모 이름 읽기 (getRoster)', true, () => getDoc(doc(t, 'classes', CODE, 'private', 'roster')))
  await expect('다른 교사: 남의 반 메모 이름 읽기', false, () => getDoc(doc(other.db, 'classes', CODE, 'private', 'roster')))
  await expect('다른 교사: 남의 반 메모 이름 쓰기', false, () => setDoc(doc(other.db, 'classes', CODE, 'private', 'roster'), { x: 'y' }, { merge: true }))
  await expect('교사: 별명 기록 쿼리 (nicknameHistory)', true, () => getDocs(query(collection(t, 'nicknameHistory'), where('classCode', '==', CODE))))
  await expect('교사: 별명 기록 직접 쓰기', false, () => addDoc(collection(t, 'nicknameHistory'), { classCode: CODE }))

  // ── 학생 (서버 함수 student-login이 만드는 토큰과 같은 클레임)
  const student = await clientAs('student', await adminAuth.createCustomToken(S_UID, { role: 'student', classCode: CODE, number: 1 }))
  const s = student.db
  await expect('학생: 내 학생 문서 읽기 (getCurrentStudent)', true, () => getDoc(doc(s, 'students', S_UID)))
  await expect('학생: 별명을 Firestore에 직접 쓰기 (서버 함수 student-profile만)', false, () => updateDoc(doc(s, 'students', S_UID), { nickname: '규칙점검' }))
  await adminDb.doc(`students/${S_UID}`).update({ nickname: '규칙점검' }) // 서버 함수가 하는 일
  await expect('학생: 선생님 메모 이름 읽기', false, () => getDoc(doc(s, 'classes', CODE, 'private', 'roster')))
  await expect('학생: 별명 기록 읽기', false, () => getDocs(query(collection(s, 'nicknameHistory'), where('classCode', '==', CODE))))
  await expect('학생: 비밀번호 상태(pinChanged) 직접 바꾸기', false, () => updateDoc(doc(s, 'students', S_UID), { pinChanged: true }))
  await expect('학생: 잠김 표시(locked) 직접 바꾸기', false, () => updateDoc(doc(s, 'students', S_UID), { locked: true, nickname: '규칙점검2' }))
  await expect('학생: 내 반 읽기 (getClass)', true, () => getDoc(doc(s, 'classes', CODE)))
  await expect('학생: 작품 읽기 (getArtwork)', true, () => getDoc(doc(s, 'artworks', artworkId)))
  await expect('학생: 선생님 작품 목록 쿼리 (listArtworksByOwner, 전체 공개·무작위)', true, () =>
    getDocs(query(collection(s, 'artworks'), where('ownerUid', '==', T_UID))))
  await expect('학생: 작품 여러 개 불러오기 (listArtworksByIds, documentId in)', true, () =>
    getDocs(query(collection(s, 'artworks'), where(fs.documentId(), 'in', [artworkId, 'no-such-artwork']))))
  await expect('학생: studentSecrets 읽기', false, () => getDoc(doc(s, 'studentSecrets', S_UID)))

  let sid
  await expect('학생: 세션 만들기 (createSession)', true, async () => {
    const ref = await addDoc(collection(s, 'sessions'), {
      classCode: CODE, studentUid: S_UID, number: 1, gradeLevel: 4, artworkId, chooseMethod: 'card', status: 'looking',
      marks: [], zoomCount: 0, firstEssay: '', finalEssay: '', addedSentences: [], revisions: [], favorite: false,
      timing: { startedAt: Timestamp.now(), lookingAt: serverTimestamp() }, introReadMs: 0, updatedAt: serverTimestamp(),
    })
    sid = ref.id
    track(`sessions/${sid}`)
  })
  await expect('학생: turnCount를 넣어 세션 만들기 (대화 건너뛰기)', false, async () => {
    const ref = await addDoc(collection(s, 'sessions'), { classCode: CODE, studentUid: S_UID, status: 'looking', turnCount: { first: 3 } })
    track(`sessions/${ref.id}`)
  })
  await expect('학생: 내 세션 목록 쿼리 (listMySessions)', true, () => getDocs(query(collection(s, 'sessions'), where('studentUid', '==', S_UID))))
  await expect('학생: 세션 읽기·지켜보기 (getSession/watchSession)', true, () => getDoc(doc(s, 'sessions', sid)))
  const save = (patch) => updateDoc(doc(s, 'sessions', sid), { ...patch, updatedAt: serverTimestamp() })
  const mark = (i, note = '사람') => ({ id: `m${i}`, shape: 'circle', points: [{ x: 0.5, y: 0.5 }, { x: 0.52, y: 0.5 }, { x: 0.5, y: 0.52 }], center: [0.5, 0.5], bbox: [0.46, 0.46, 0.54, 0.54], area: 0.005, place: '한가운데', note, createdAt: Date.now() })
  await expect('학생: 자동 저장 ② 표시·확대 횟수', true, () => save({ marks: [mark(1), mark(2, '어두운 하늘')], zoomCount: 2 }))
  await expect('학생: 표시 8개', true, () => save({ marks: Array.from({ length: 8 }, (_, i) => mark(i)) }))
  await expect('학생: 표시 9개 (8개까지)', false, () => save({ marks: Array.from({ length: 9 }, (_, i) => mark(i)) }))
  await expect('학생: 표시 메모 61자 (60자까지)', false, () => save({ marks: [mark(1), mark(2, '가'.repeat(61))] }))
  await expect('학생: 표시 메모 60자', true, () => save({ marks: [mark(1, '가'.repeat(60))] }))
  await expect('학생: 루미 대화(chat) 직접 쓰기', false, () => save({ chat: [{ role: 'lumi', text: 'x' }] }))
  await expect('학생: 대화 3번 전에 ④ 첫 감상으로', false, () => save({ status: 'writingFirst' }))

  // 서버 함수(lumi-chat)가 하는 일: 대화 3번
  await adminDb.doc(`sessions/${sid}`).update({ status: 'chatting', chat: [{ role: 'lumi', text: '무엇이 보여?', phase: 'first' }], turnCount: { first: 3, connect: 0 }, readyToWrite: true })

  await expect('학생: ④ 첫 감상으로 (advance writingFirst)', true, () => save({ status: 'writingFirst', 'timing.writingFirstAt': serverTimestamp() }))
  await expect('학생: 자동 저장 ④ 첫 감상', true, () => save({ firstEssay: '첫 감상 쓰는 중' }))
  await expect('학생: ⑤ 소개 글로 + 첫 감상 저장', true, () => save({ status: 'reading', 'timing.readingAt': serverTimestamp(), firstEssay: '첫 감상 완성' }))
  await expect('학생: ⑤ 이후 첫 감상 고치기', false, () => save({ firstEssay: '몰래 고침' }))
  await expect('학생: 읽은 시간 + ⑥으로', true, () => save({ introReadMs: 30000, status: 'writingFinal', 'timing.writingFinalAt': serverTimestamp() }))
  await expect('학생: 자동 저장 ⑥ 완성 감상', true, () => save({ finalEssay: '첫 감상 완성\n더 쓴 글' }))
  await expect('학생: ⑦ 완성 (metrics, addedSentences, done)', true, () => save({
    status: 'done', 'timing.doneAt': serverTimestamp(), finalEssay: '첫 감상 완성\n더 쓴 글', addedSentences: ['더 쓴 글'],
    metrics: { first: { markCount: 1, evidenceSentences: 0, artTerms: [], artTermCount: 0 }, final: { markCount: 1, evidenceSentences: 0, artTerms: [], artTermCount: 0 } },
  }))
  await expect('학생: 완성 뒤 완성 감상 고치기', false, () => save({ finalEssay: '몰래 고침' }))
  await expect('학생: 마친 감상(done)을 다시 하는 중으로', false, () => save({ status: 'writingFinal' }))
  await expect('학생: 마친 감상(done)을 dropped로', false, () => save({ status: 'dropped' }))
  // 하던 감상 여러 개: 두 번째 세션 만들기 → 처음부터 다시(dropped) → dropped를 되살리기
  let sid2
  await expect('학생: 다른 그림으로 두 번째 세션 만들기 (하던 감상 여러 개)', true, async () => {
    const ref = await addDoc(collection(s, 'sessions'), {
      classCode: CODE, studentUid: S_UID, number: 1, gradeLevel: 4, artworkId, chooseMethod: 'card', status: 'looking',
      marks: [], zoomCount: 0, firstEssay: '', finalEssay: '', addedSentences: [], revisions: [], favorite: false,
      timing: { startedAt: Timestamp.now(), lookingAt: serverTimestamp() }, introReadMs: 0, updatedAt: serverTimestamp(),
    })
    sid2 = ref.id
    track(`sessions/${sid2}`)
  })
  await expect('학생: 하는 중 → dropped (처음부터 다시 하기)', true, () => updateDoc(doc(s, 'sessions', sid2), { status: 'dropped', updatedAt: serverTimestamp() }))
  await expect('학생: dropped를 다시 하는 중으로', false, () => updateDoc(doc(s, 'sessions', sid2), { status: 'looking', updatedAt: serverTimestamp() }))

  await expect('학생: 아직 없는 갤러리 문서 읽기 (isInGallery → 코드가 "없음"으로 처리)', false, () => getDoc(doc(s, 'gallery', sid)))
  await expect('학생: 갤러리에 올리기 (postToGallery)', true, async () => {
    await setDoc(doc(s, 'gallery', sid), {
      classCode: CODE, studentUid: S_UID, number: 1, nickname: '규칙점검', artworkId, finalEssay: '첫 감상 완성\n더 쓴 글',
      marks: [mark(1)], hidden: false, stickers: {}, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    })
    track(`gallery/${sid}`)
  })
  await expect('학생: 내 갤러리 문서 읽기 (isInGallery)', true, () => getDoc(doc(s, 'gallery', sid)))
  await expect('학생: 반 갤러리 쿼리 (listGallery, hidden == false)', true, () =>
    getDocs(query(collection(s, 'gallery'), where('classCode', '==', CODE), where('hidden', '==', false))))
  await expect('학생: 고쳐 쓰기 + 별표 (addRevision/setFavorite)', true, () => save({ revisions: [{ text: '고친 글', note: '점검', at: Date.now() }], favorite: true }))
  await expect('학생: 갤러리 글을 고친 글로 (revisedAt)', true, () =>
    updateDoc(doc(s, 'gallery', sid), { finalEssay: '고친 글', revisedAt: serverTimestamp(), updatedAt: serverTimestamp() }))
  await expect('학생: 갤러리 글 숨기기 (교사만)', false, () => updateDoc(doc(s, 'gallery', sid), { hidden: true }))
  // 나의 갤러리: 감상 고치기 (editEssay) — 고친 글·고친 시각·횟수·표시 메모만
  await expect('학생: 나의 갤러리 감상 고치기 (revisions, editedAt, editCount, 표시 메모)', true, () =>
    save({ revisions: [{ text: '고친 글', note: '', at: Date.now() }, { text: '또 고친 글', note: '', at: Date.now() }], editedAt: serverTimestamp(), editCount: 2, marks: [mark(1, '고친 메모')] }))
  await expect('학생: 마친 감상의 표시 모양 바꾸기', false, () =>
    save({ marks: [{ ...mark(1, '고친 메모'), points: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.1 }, { x: 0.1, y: 0.2 }] }] }))
  await expect('학생: 마친 감상의 지표(metrics) 바꾸기', false, () => save({ metrics: { first: {}, final: {} } }))
  await expect('학생: 마친 감상의 처음 완성본 바꾸기', false, () => save({ finalEssay: '몰래' }))
  await expect('학생: 갤러리 글의 표시 메모 바꾸기', true, () =>
    updateDoc(doc(s, 'gallery', sid), { marks: [mark(1, '고친 메모')], finalEssay: '또 고친 글', revisedAt: serverTimestamp(), updatedAt: serverTimestamp() }))
  await expect('학생: 갤러리에서 내리기 (unpostFromGallery)', true, () => deleteDoc(doc(s, 'gallery', sid)))
  await expect('학생: 다시 올리기 (postToGallery)', true, () =>
    setDoc(doc(s, 'gallery', sid), {
      classCode: CODE, studentUid: S_UID, number: 1, nickname: '규칙점검', artworkId, finalEssay: '또 고친 글', recordAt: serverTimestamp(),
      marks: [mark(1, '고친 메모')], hidden: false, stickers: {}, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }))

  // ── 교사: 기록 확인·메모·갤러리 관리·내보내기
  await expect('교사: 반 세션 쿼리 (watchClassSessions/listClassSessions)', true, () => getDocs(query(collection(t, 'sessions'), where('classCode', '==', CODE))))
  await expect('교사: 교사 메모 (setTeacherNote)', true, () => updateDoc(doc(t, 'sessions', sid), { teacherNote: '점검 메모' }))
  await expect('교사: 학생 감상 글 고치기', false, () => updateDoc(doc(t, 'sessions', sid), { finalEssay: 'x' }))
  await expect('교사: 반 갤러리 전체 쿼리 (listGallery includeHidden)', true, () => getDocs(query(collection(t, 'gallery'), where('classCode', '==', CODE))))
  await expect('교사: 반 갤러리 쿼리 (hidden == false, 갤러리 교사 보기)', true, () =>
    getDocs(query(collection(t, 'gallery'), where('classCode', '==', CODE), where('hidden', '==', false))))
  await expect('교사: 갤러리 숨기기 (setGalleryHidden)', true, () => updateDoc(doc(t, 'gallery', sid), { hidden: true, updatedAt: serverTimestamp() }))
  await expect('학생: 선생님이 숨긴 글 내리기 (내렸다 다시 올려 숨김 풀기)', false, () => deleteDoc(doc(s, 'gallery', sid)))
  await expect('학생: 내 갤러리 글 목록 (listMyGallery, 숨긴 글 포함)', true, () => getDocs(query(collection(s, 'gallery'), where('studentUid', '==', S_UID))))
  await expect('다른 교사: 남의 반 세션 쿼리', false, () => getDocs(query(collection(other.db, 'sessions'), where('classCode', '==', CODE))))
  await expect('교사: 내 작품 지우기 (deleteArtwork)', true, async () => {
    await deleteDoc(doc(t, 'artworks', artworkId))
    created.docs = created.docs.filter((p) => p !== `artworks/${artworkId}`)
  })

  for (const c of [teacher, other, student]) await deleteApp(c.app)
} catch (e) {
  console.error('점검 중 멈춤:', e)
} finally {
  // ── 시험 데이터 지우기 (관리자 권한)
  for (const path of created.docs.reverse()) await adminDb.doc(path).delete().catch(() => {})
  await adminAuth.deleteUsers(created.users).catch(() => {})
  console.log(`(시험 데이터 ${created.docs.length}개와 시험 계정 ${created.users.length}개를 지웠어요)`)
}

process.exit(report() ? 1 : 0)
