// 저장해도 되는 그림 라이선스인지 (교과서 명화 목록·썸네일 받기가 같은 규칙을 씀)
// 위키미디어 공용 LicenseShortName이 Public domain / PD… / CC0 / 공공누리(KOGL) 제1유형일 때만
export function licenseOk(license) {
  const l = String(license ?? '').trim()
  return (
    /^public domain/i.test(l) ||
    /^PD/i.test(l) ||
    /^CC0/i.test(l) ||
    /(KOGL|공공누리).*(Type\s*1(?!\d)|제\s*1\s*유형|1유형)/i.test(l)
  )
}
