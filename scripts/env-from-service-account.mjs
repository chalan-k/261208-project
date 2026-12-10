// service-account.json의 project_id, client_email, private_key를 .env.local에 넣기
// 사용법 (프로젝트 폴더에서): node scripts/env-from-service-account.mjs [비밀키파일.json]
// - 비밀 키는 화면에 출력하지 않습니다.
// - private_key의 줄바꿈은 \n 글자로 바꿔 한 줄로 저장합니다 (서버 함수가 되돌림).
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const keyFile = process.argv[2] || 'service-account.json'
const envFile = '.env.local'

if (!existsSync(keyFile)) {
  console.error(`${keyFile} 파일이 없어요. 프로젝트 폴더에 넣고 다시 실행해 주세요.`)
  process.exit(1)
}

const sa = JSON.parse(readFileSync(keyFile, 'utf8'))
if (sa.type !== 'service_account' || !sa.project_id || !sa.client_email || !sa.private_key) {
  console.error('서비스 계정 비밀 키 파일이 아닌 것 같아요. Firebase 콘솔 > 프로젝트 설정 > 서비스 계정 > 새 비공개 키 생성으로 받은 파일인지 확인해 주세요.')
  process.exit(1)
}

const values = {
  FIREBASE_PROJECT_ID: sa.project_id,
  FIREBASE_CLIENT_EMAIL: sa.client_email,
  FIREBASE_PRIVATE_KEY: `"${sa.private_key.replace(/\r?\n/g, '\\n')}"`,
}

let env = existsSync(envFile) ? readFileSync(envFile, 'utf8') : ''
for (const [name, value] of Object.entries(values)) {
  const line = `${name}=${value}`
  const re = new RegExp(`^${name}=.*$`, 'm')
  env = re.test(env) ? env.replace(re, () => line) : `${env.trimEnd()}\n${line}\n`
}
writeFileSync(envFile, env)

console.log(`.env.local에 넣었어요: FIREBASE_PROJECT_ID=${sa.project_id}, FIREBASE_CLIENT_EMAIL=${sa.client_email}, FIREBASE_PRIVATE_KEY=(숨김)`)
