# R1 시장 분석 (분석가)

## 결론
1. **수요는 있으나 "장르 수요"이지 "이 게임 수요"가 아니다.** 아늑한/무압박 빌더는 검증된 시장이다(Townscaper, Tiny Glade, Dorfromantik). 다만 Steam의 cozy 태그 게임은 2024년 389개 -> 2025년 약 650개로 급증해 경쟁이 심하고, 성공률은 낮다. 수요의 본질은 "분위기+공유 가능한 스크린샷+첫 5분의 마법"이다.
2. **테크트리: 넣지 말 것.** 비교작 중 성공작에 테크트리가 있는 것은 없다. 대신 "발견의 진행(도감, 해금)"은 가볍게 권장한다.
3. **재화: 넣지 말 것(적어도 화폐 경제는).** 재화는 경영 시뮬 느낌을 만들어 "무압박 창작" 포지션을 해치고, 웹/모바일 F2P로 연결하면 장르 팬의 반감을 산다. 필요하면 "플레이 시간으로 쌓이는 비경제적 진행 게이지"로 대체.
4. **수익모델: 웹 무료 체험판(데모) + Steam 유료 단품(약 $5~10대)**, 이후 모바일 유료 단품 이식 검토. F2P/광고는 비추.
5. **차별화: 파랑·흰 단색 미학은 마케팅 훅으로 매우 강하다**(썸네일 한 장으로 식별). 단, 단색은 발견의 보상감(새 요소가 눈에 띄는 정도)을 약하게 만들 위험이 있어 형태·그림자·애니메이션으로 보완해야 한다.

## 근거 (비교작)
| 게임 | 가격/플랫폼 | 성과(출처 표기, 대부분 추정) |
|---|---|---|
| Townscaper (Raw Fury) | 유료 단품, PC/Switch/모바일 | 2021년 PC+Switch 50만 장 이상(Raw Fury 보도자료 인용); 얼리액세스 2주에 10만(Edge). 서드파티 추정은 46만~150만으로 편차 큼 |
| Tiny Glade | Steam 유료(정가는 검색에서 확인 못함, 기억상 약 $15 내외 - 추정) | 출시 1개월 약 61.6만 장(개발사/GameDiscoverCo). 위시리스트 100만 이상으로 출시(GamesRadar). Next Fest 효과가 결정적 |
| Dorfromantik | Steam 유료 약 $10(추정), PC/Switch/Mac | 공식치 없음. 추정 55만~200만(Boxleiter류 추정, SteamSpy 100만~200만) |
| Islanders | Steam 정가 $4.99, 잦은 70% 할인 | 리뷰 약 1.6만 건, 94% 긍정(Notebookcheck). 판매량 공식치 없음. 저가 박리다매 구조 |
| Mini Motorways | Steam $9.99, Apple Arcade 구독, Switch | 판매량 미확인. 구독(Apple Arcade)+유료 단품 병행 사례 |

시사점:
- 모두 **유료 단품**이며 F2P/재화 경제가 핵심인 성공작은 이 조사에 없다. Townscaper는 "게임이 아닌데도" 팔렸다(MCV 헤드라인) - 목표/재화 없이도 팔린다는 증거.
- 흥행 작품 공통점은 **소셜 공유되는 비주얼 + 즉시 이해되는 한 가지 조작**이다. 이 프로젝트의 도로 드래그 + 자동 건물 생성은 이 구조와 맞다.
- 시장 포화: 저가(<$5) 쏠림, 위시리스트->구매 전환이 어렵다(Steam Page Analyzer, PC Gamer). 따라서 낮은 가격 경쟁보다 비주얼 정체성으로 승부해야 한다.
- 성공 사례 대부분 1~3인 팀이고 출시 후 업데이트로 유지(Tiny Glade 품질 패치 등).

## 테크트리/재화가 판매·리텐션에 미치는 영향
- 판매: 스토어 페이지에서 "relaxing, no fail state, creative"가 구매 이유다. 테크트리/재화는 이 약속을 흐린다(근거: 위 비교작 어디에도 없음. 직접 인과 데이터는 없어 **추정**).
- 리텐션: 이 장르의 리텐션은 "또 만들고 싶은 충동 + 새 요소 발견"이다. 이미 설계된 랜덤 3택1 획득이 그 역할을 한다. 필요한 보강은 **도감(수집 진행률), 희귀 요소의 발견 순간 연출, 저장/갤러리/스크린샷 공유**지 화폐가 아니다.
- 가벼운 대안: (a) 도로 길이/도시 규모에 따른 "요소 해금 단계"(테크트리가 아닌 선형 해금), (b) 일일/세션 보상 대신 "N개 건물마다 3택1".

## 제안
- 웹 무료 데모(핵심 도로 그리기 + 일부 요소)를 만들어 바이럴(스크린샷/GIF), 완성 시 Steam 위시리스트로 유도. Steam Next Fest 참가를 목표로 로드맵 설계(Tiny Glade 사례).
- 가격: Steam $6~10 구간 권장(추정). Islanders식 $5 이하는 소득 한계가 큼.
- 필수 기능: 도시 저장/불러오기, 스크린샷/GIF 내보내기, 공유 링크(웹의 강점), 사진 모드(UI 숨김).
- 마케팅: "한 가지 색, 한 개의 선" 캐치프레이즈. 파랑·흰 팔레트로 일관된 트레일러/썸네일. 청사진 느낌(블루프린트) 연상 + 격자가 그릴 때만 나타나는 연출이 데모 GIF에 적합.
- 모바일은 후순위: Townscaper가 모바일 이식으로 확장했으나 유료 이식이었다. 터치 드래그 조작은 이 게임에 잘 맞는다.

## 리스크
- **단색 피로**: 파랑·흰 단색은 정체성이지만 변별력 있는 요소 발견(희귀도)을 약화시킬 수 있다. 형태/애니메이션/사운드로 보상 연출 필요.
- **콘텐츠 깊이**: 요소 수가 적으면 10~20시간 리텐션을 못 만든다(추정). 요소 풀 규모를 일찍 정해야 한다.
- **웹 퍼포먼스/수익화 한계**: 웹 단독은 수익화가 약하다. 광고/F2P는 장르 정서와 충돌.
- 수치의 불확실성: Steam 판매량은 모두 추정이다. 본 문서의 판매량은 방향성 근거로만 쓸 것.

## 출처
- MCV: Townscaper 38만 Steam 헤드라인 https://mcvuk.com/business-news/when-we-made-townscaper
- GameRevenueData Townscaper 추정 https://gamerevenuedata.pages.dev/games/townscaper/
- Raijin Townscaper https://raijin.gg/app/1291340/Townscaper
- Raw Fury 보도자료(Switch) https://www.gamespress.com/Oskar-Stalberg-Raw-Furys-Townscaper-Is-Now-Officially-Available-on-Nin
- Tiny Glade 60만 판매 https://wnhub.io/news/investment/item-45983 , https://newsletter.gamediscover.co/p/how-tiny-glade-built-its-way-to-600k
- Tiny Glade 위시리스트 https://gamesradar.com/games/simulation/im-starting-to-think-people-like-cozy-games-a-little-steam-next-fest-darling-about-doodling-castles-whose-devs-thought-was-very-niche-hits-1-million-wishlists
- Dorfromantik 추정 https://gamerevenuedata.pages.dev/games/dorfromantik/ , https://www.steampageanalyzer.com/games/1455840 , https://www.steamspy.com/dev/Toukana+Interactive
- Islanders 가격/리뷰 https://steamdb.info/app/1046030 , https://www.notebookcheck.net/With-94-positive-reviews-this-city-builder-is-currently-available-for-less-than-1-50-on-Steam.1421872.0.html
- Mini Motorways 가격 https://steamdb.info/app/1127500
- Cozy 시장 https://www.pcgamer.com/games/life-sim/are-we-in-the-cozy-gaming-gold-rush-era-cozy-has-grown-over-250-percent-on-steam-and-200-percent-in-my-inbox-since-2024/ , https://www.steampageanalyzer.com/niches/cozy
