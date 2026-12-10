// 예시 작품 8점: 교사 화면 [작품] 탭의 "예시 작품 넣기"로 라이브러리에 추가할 수 있음
// 이미지: 위키미디어 커먼즈의 저작권 만료(Public Domain) 그림, 긴 변 1920px 축소본
// ※ 소개 글은 예시 초안입니다. 넣을 때 "검수 완료"는 모두 꺼진 상태로 들어가므로,
//   교사가 원문(소장처 페이지)과 대조한 뒤 검수 완료를 눌러야 학생에게 보입니다.

const WM = 'https://upload.wikimedia.org/wikipedia/commons/thumb/'
const thumb = (path) => `${WM}${path}/1920px-${path.split('/').pop()}`
const page = (name) => `https://commons.wikimedia.org/wiki/File:${name}`

export const SAMPLE_ARTWORKS = [
  {
    id: 'a1',
    title: '씨름',
    artist: '김홍도',
    year: '18세기 후반',
    collection: '국립중앙박물관',
    imageUrl: thumb('e/ef/Danwon_Ssireum.jpg'),
    license: 'Public Domain',
    sourceUrl: page('Danwon_Ssireum.jpg'),
    cardCrop: { x: 0.3, y: 0.36, w: 0.4, h: 0.3 },
    aiContext:
      '가운데에서 맞붙어 씨름하는 두 사람, 둘레에 둥글게 앉거나 선 구경꾼들, 아래쪽에 엿판을 멘 소년, 벗어 놓은 신발, 배경은 비어 있음.',
    intro: {
      g34:
        '조선 시대 화가 김홍도가 그린 「씨름」이에요. 사람들이 둥글게 모여 앉아 두 사람의 씨름을 구경하고 있어요. 김홍도는 사람들이 일하고 노는 모습을 많이 그렸어요. 구경하는 사람들의 얼굴 표정과 앉은 모양을 하나씩 찾아보세요.',
      g56:
        '「씨름」은 조선 후기 화가 김홍도가 그린 풍속화로, 『단원 풍속도첩』에 들어 있어요. 구경꾼들이 둥글게 둘러앉아 있어서 보는 사람의 눈길이 자연스럽게 가운데의 씨름꾼에게 모여요. 배경을 그리지 않아 인물들에 더 집중하게 돼요. 구경꾼들의 표정과 몸짓이 저마다 달라서, 어떤 사람들은 누가 이길지 짐작할 수 있다고 보기도 해요. 혼자 다른 곳을 보는 사람이 있는지도 찾아보세요.',
      reviewed: { g34: true, g56: true },
    },
  },
  {
    id: 'a2',
    title: '서당',
    artist: '김홍도',
    year: '18세기 후반',
    collection: '국립중앙박물관',
    imageUrl: thumb('0/03/Danwon_Seodang.jpg'),
    license: 'Public Domain',
    sourceUrl: page('Danwon_Seodang.jpg'),
    cardCrop: { x: 0.32, y: 0.3, w: 0.36, h: 0.3 },
    aiContext:
      '가운데에 등을 돌리고 앉아 눈물을 닦는 아이, 그 앞의 훈장님과 책상, 둘레에 둥글게 앉아 웃는 아이들, 바닥에 놓인 책들.',
    intro: {
      g34:
        '김홍도가 그린 「서당」이에요. 서당은 옛날 아이들이 글을 배우던 곳이에요. 가운데에 있는 아이와 둘레에 앉은 아이들의 표정이 서로 달라요. 아이들의 얼굴을 하나씩 살펴보세요.',
      g56:
        '「서당」은 조선 후기 화가 김홍도의 풍속화로, 『단원 풍속도첩』에 들어 있어요. 서당은 조선 시대 아이들이 한문을 배우던 곳이에요. 인물들이 둥글게 자리 잡고 있어서 가운데 아이에게 눈길이 모여요. 어떤 사람들은 가운데 아이가 꾸중을 들은 장면이라고 보기도 해요. 둘레 아이들의 표정과 훈장님의 표정을 비교해 보세요.',
      reviewed: { g34: true, g56: true },
    },
  },
  {
    id: 'a3',
    title: '인왕제색도',
    artist: '정선',
    year: '1751년',
    collection: '국립중앙박물관',
    imageUrl: thumb('a/a7/Inwangjesaekdo.jpg'),
    license: 'Public Domain',
    sourceUrl: page('Inwangjesaekdo.jpg'),
    cardCrop: { x: 0.35, y: 0.08, w: 0.3, h: 0.45 },
    aiContext:
      '가운데에 크고 검은 바위산, 산 중턱을 덮은 흰 안개, 아래쪽 나무숲과 집 한 채, 왼쪽 위에 쓴 글씨.',
    intro: {
      g34:
        '조선 시대 화가 정선이 그린 「인왕제색도」예요. 비가 그친 뒤의 인왕산 모습을 그렸어요. 산과 안개, 나무가 어디에 있는지 찾아보세요.',
      g56:
        '「인왕제색도」는 조선 후기 화가 정선이 1751년에 그린 그림이에요. 제목은 "비가 갠 뒤의 인왕산"이라는 뜻이에요. 정선은 우리 땅의 실제 경치를 보고 그리는 진경산수화로 알려져 있어요. 짙은 먹으로 칠한 바위와 흰 안개가 강하게 대비돼요. 어떤 부분이 무겁게 보이고 어떤 부분이 가볍게 보이는지 비교해 보세요.',
      // 화면 확인용: 3~4학년용은 아직 검수 전 → "선생님이 소개 글을 준비 중이에요"
      reviewed: { g34: false, g56: true },
    },
  },
  {
    id: 'a4',
    title: '눈 속의 사냥꾼',
    artist: '피터르 브뤼헐',
    year: '1565년',
    collection: '빈 미술사 박물관 (오스트리아)',
    imageUrl: thumb('d/d8/Pieter_Bruegel_the_Elder_-_Hunters_in_the_Snow_%28Winter%29_-_Google_Art_Project.jpg'),
    license: 'Public Domain',
    sourceUrl: page('Pieter_Bruegel_the_Elder_-_Hunters_in_the_Snow_(Winter)_-_Google_Art_Project.jpg'),
    cardCrop: { x: 0.05, y: 0.3, w: 0.35, h: 0.35 },
    aiContext:
      '왼쪽 아래 개들과 함께 눈길을 걷는 사냥꾼들, 앙상한 나무와 새들, 왼쪽에 불을 피우는 사람들, 아래쪽 얼어붙은 연못에서 노는 사람들, 멀리 뾰족한 산.',
    intro: {
      g34:
        '네덜란드 지역의 화가 브뤼헐이 그린 「눈 속의 사냥꾼」이에요. 추운 겨울, 사냥을 마친 사람들이 마을로 돌아오는 모습이에요. 멀리 얼음 위에서 노는 사람들도 찾아보세요.',
      g56:
        '「눈 속의 사냥꾼」은 16세기 화가 피터르 브뤼헐이 1565년에 그린 그림이에요. 계절을 그린 여러 그림 가운데 하나로, 겨울을 나타내요. 앞쪽의 사냥꾼과 나무는 크고 진하게, 뒤쪽의 마을과 산은 작고 흐리게 그려서 멀고 가까움을 나타냈어요. 하얀 눈과 짙은 나무·사람이 대비돼요. 앞쪽과 뒤쪽 사람들의 모습을 비교해 보세요.',
      reviewed: { g34: true, g56: true },
    },
  },
  {
    id: 'a5',
    title: '아이들의 놀이',
    artist: '피터르 브뤼헐',
    year: '1560년',
    collection: '빈 미술사 박물관 (오스트리아)',
    imageUrl: thumb('1/1e/Pieter_Bruegel_the_Elder_-_Children%E2%80%99s_Games_-_Google_Art_Project.jpg'),
    license: 'Public Domain',
    sourceUrl: page('Pieter_Bruegel_the_Elder_-_Children%E2%80%99s_Games_-_Google_Art_Project.jpg'),
    cardCrop: { x: 0.35, y: 0.5, w: 0.3, h: 0.3 },
    aiContext:
      '넓은 광장 곳곳에서 노는 아주 많은 아이들, 굴렁쇠 굴리기, 말타기, 물구나무서기 같은 여러 놀이, 오른쪽으로 길게 뻗은 길, 왼쪽 위 강과 나무.',
    intro: {
      g34:
        '브뤼헐이 그린 「아이들의 놀이」예요. 넓은 광장에서 아이들이 여러 가지 놀이를 하고 있어요. 내가 아는 놀이를 몇 가지나 찾을 수 있는지 살펴보세요.',
      g56:
        '「아이들의 놀이」는 피터르 브뤼헐이 1560년에 그린 그림이에요. 화면 가득 아주 많은 아이들이 저마다 다른 놀이를 하고 있어요. 위에서 내려다보는 듯한 시점으로 그려서 광장 전체가 한눈에 보여요. 비슷한 색의 옷을 입은 아이들이 곳곳에 반복되어 화면에 리듬이 생겨요. 오늘날의 놀이와 닮은 놀이를 찾아 비교해 보세요.',
      reviewed: { g34: true, g56: true },
    },
  },
  {
    id: 'a6',
    title: '별이 빛나는 밤',
    artist: '빈센트 반 고흐',
    year: '1889년',
    collection: '뉴욕 현대미술관 (미국)',
    // Google Art Project 원본은 너무 커서(512MB 초과) 위키미디어가 축소본을 만들지 못함 → 1879px 원본 사용
    imageUrl: 'https://upload.wikimedia.org/wikipedia/commons/c/cd/VanGogh-starry_night.jpg',
    license: 'Public Domain',
    sourceUrl: page('VanGogh-starry_night.jpg'),
    cardCrop: { x: 0.3, y: 0.08, w: 0.35, h: 0.35 },
    aiContext:
      '소용돌이치는 밤하늘, 노랗게 빛나는 별들과 초승달, 왼쪽 앞에 불꽃처럼 솟은 짙은 나무, 아래쪽 작은 마을과 뾰족한 탑, 멀리 산.',
    intro: {
      g34:
        '네덜란드 화가 빈센트 반 고흐가 그린 「별이 빛나는 밤」이에요. 밤하늘과 별, 조용한 마을을 그렸어요. 붓으로 칠한 자국이 어떤 모양인지 가까이 들여다보세요.',
      g56:
        '「별이 빛나는 밤」은 빈센트 반 고흐가 1889년에 그린 그림이에요. 고흐는 프랑스 남부의 요양원에 머물며 창밖 풍경을 바탕으로 이 그림을 그렸다고 알려져 있어요. 굵고 짧은 붓 자국이 반복되어 하늘이 움직이는 것처럼 보여요. 파란 하늘과 노란 별이 보색처럼 대비돼요. 하늘과 마을의 붓 자국이 어떻게 다른지 비교해 보세요.',
      reviewed: { g34: true, g56: true },
    },
  },
  {
    id: 'a7',
    title: '가나가와 해변의 높은 파도',
    artist: '가쓰시카 호쿠사이',
    year: '1831년 무렵',
    collection: '여러 미술관에 인쇄본이 있음 (목판화)',
    imageUrl: thumb('a/a5/Tsunami_by_hokusai_19th_century.jpg'),
    license: 'Public Domain',
    sourceUrl: page('Tsunami_by_hokusai_19th_century.jpg'),
    cardCrop: { x: 0.05, y: 0.08, w: 0.35, h: 0.4 },
    aiContext:
      '왼쪽에 손톱처럼 휘어진 커다란 파도와 흰 물거품, 파도 아래 길쭉한 배 세 척과 노 젓는 사람들, 가운데 멀리 작은 눈 덮인 산, 오른쪽 위 글씨.',
    intro: {
      g34:
        '일본 화가 호쿠사이가 만든 판화 「가나가와 해변의 높은 파도」예요. 판화라서 같은 그림을 여러 장 찍을 수 있었어요. 큰 파도 아래에 무엇이 있는지 찾아보세요.',
      g56:
        '「가나가와 해변의 높은 파도」는 일본의 화가 가쓰시카 호쿠사이가 1831년 무렵 만든 목판화예요. 후지산을 여러 곳에서 바라본 연작 가운데 한 장이에요. 앞쪽의 커다란 파도와 멀리 작게 보이는 산이 크기 대비를 이루어요. 파도 끝의 물거품은 반복되는 작은 모양으로 표현됐어요. 파도와 산, 배의 크기를 비교해 보세요.',
      reviewed: { g34: true, g56: true },
    },
  },
  {
    id: 'a8',
    title: '진주 귀고리를 한 소녀',
    artist: '요하네스 페르메이르',
    year: '1665년 무렵',
    collection: '마우리츠하위스 미술관 (네덜란드)',
    imageUrl: thumb('0/0f/1665_Girl_with_a_Pearl_Earring.jpg'),
    license: 'Public Domain',
    sourceUrl: page('1665_Girl_with_a_Pearl_Earring.jpg'),
    cardCrop: { x: 0.42, y: 0.45, w: 0.3, h: 0.28 },
    aiContext:
      '어두운 배경 앞에서 어깨 너머로 돌아보는 소녀, 파란색과 노란색 천을 머리에 두름, 빛나는 진주 귀고리, 살짝 벌어진 입.',
    intro: {
      g34:
        '네덜란드 화가 페르메이르가 그린 「진주 귀고리를 한 소녀」예요. 소녀가 고개를 돌려 이쪽을 바라보고 있어요. 그림에서 가장 밝게 빛나는 곳을 찾아보세요.',
      g56:
        '「진주 귀고리를 한 소녀」는 17세기 네덜란드 화가 요하네스 페르메이르가 1665년 무렵 그린 그림이에요. 어두운 배경 덕분에 빛을 받은 얼굴과 귀고리가 강조돼요. 머리에 두른 파란 천과 노란 천의 색이 대비를 이뤄요. 어떤 사람들은 소녀가 무언가 말하려는 순간 같다고 보기도 해요. 빛이 어느 쪽에서 들어오는지 찾아보세요.',
      reviewed: { g34: true, g56: true },
    },
  },
]
