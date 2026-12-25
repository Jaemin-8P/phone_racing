# 자료 출처

맵과 배경에 쓴 자료의 출처와 사용 조건이에요. 폰 레이서는 친구들끼리만 하는 비공개 게임이고, 저장소에 이 파일을 같이 둡니다.

## 서킷 모양·높이
- **julesr0y/f1-circuits-svg** (CC BY 4.0) — F1 서킷 모양 그림. 길 좌표로 바꾸고 실제 길이에 맞게 크기를 조정함
- **bacinger/f1-circuits** (MIT) — 현대 서킷의 위도·경도
- **TUMFTM/racetrack-database** (LGPL-3.0) — 서킷 중심선과 도로 폭
- **TracingInsights** 주행 기록 (Apache-2.0) — 실제 랩의 위치와 높이(높낮이와 출발선 위치를 맞추는 데 씀)

## 산길
- **국토지리원(일본, 国土地理院)** 표고 타일·공중사진 — 하루나·아카기·묘기·우스이·이로하자카·하코네의 산 높이와 먼 산 사진. 출처：国土地理院ウェブサイト（標高タイル・空中写真を加工して作成）
- **OpenStreetMap** 기여자 (ODbL) — 고갯길과 도시의 도로·건물·해안선. © OpenStreetMap contributors
- **C1XTZ/AssettoServer-CommunityReleases** (CC BY-SA 4.0) — 핫포가하라·쓰치사카·쓰바키 라인·사다미네·코토르 힐클라임·노르트슐라이페의 길 좌표(간격을 줄이고 매끄럽게 고쳐 씀). 이 좌표로 만든 `assets/geo/road.json`, `f1.json`의 해당 부분은 같은 조건(CC BY-SA 4.0)을 따름

## 도시·고속도로
- **OpenStreetMap** 기여자 (ODbL) — 신주쿠·로마·홍대·광안리·모나코의 건물과 길, 경부·서해안고속도로 노선
- 휴게소 위치: 한국도로공사 공개 자료

## 나무·바닥 그림
- **dgreenheck/ez-tree** (MIT, Copyright (c) 2024 Daniel Greenheck) — 잎·나무껍질·잔디·흙 사진. 겹쳐서 `assets/tex/trees.webp`, `ground.jpg`를 만듦
- 아스팔트·자갈·바위·콘크리트·모래·기와·돌길 무늬, 하늘·구름, 건물 창문, 간판은 코드로 직접 그림. 간판과 광고판의 이름은 모두 지어낸 것

## 차 모델·운전자
- 차 13대, 실내, 휠, 운전자와 손은 전부 코드로 직접 모델링한 것(외부 모델 없음). 실제 차의 크기·비율과 종류별 특징만 살렸음. 차에 붙은 엠블럼, 서킷차와 포뮬러의 그림·번호, 후원사 이름, 번호판 글자, 화물차와 버스의 회사 이름은 모두 지어낸 것이고 실제 회사와 관계없음
- 포뮬러 네 팀의 이름·엠블럼·도색과 후원사 로고(`assets/brands.webp`), 나라별 번호판(`assets/plates.webp`)도 직접 그린 것. 번호는 실제로 발급되지 않는 글자와 조합으로 지음
- 로고와 번호판을 그릴 때 쓴 글꼴(모두 SIL OFL 1.1, 그림으로만 들어 있고 글꼴 파일은 없음): Russo One, Michroma, Chakra Petch, Audiowide, Exo 2, Playfair Display, Cinzel, Orbitron, Saira Condensed, Barlow Semi Condensed, B612 Mono, Black Han Sans, M PLUS Rounded 1c, Noto Sans KR

## 실제와 다른 점
- 서킷 82개 중 34개는 실제 랩 자료로 위치와 높이까지 맞췄고, 나머지 48개는 모양과 길이만 실제이고 높낮이·출발선 위치는 대략이에요
- 산길 폭은 드리프트할 자리가 있게 실제보다 25% 넓혔어요
- 고속도로 노선은 100m 간격 자료로 만들어서 작은 굽이는 빠져 있고, 광안대교로 올라가는 램프와 관중석·피트 건물 위치는 직접 정한 거예요
