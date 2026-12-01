# 서울 장소(Venue) 3D 데이터 형식 v1

> 담당: 서울 3D 장소 레이어. 계약 타입은 `app/src/shared/types.ts`의 `Venue`(변경 금지), 런타임 코드는 `app/src/renderer/src/core/geo/`, 베이크 스크립트는 `tools/venues/bake.py`.

## 1. 파일 위치 (결정 사항)

| 파일 | 위치 | 비고 |
| --- | --- | --- |
| 장소 메타데이터 `index.json` (`Venue[]`) | `app/src/renderer/public/venues/index.json` | |
| 장소 지오메트리 `<id>.json` | `app/src/renderer/public/venues/<id>.json` | `Venue.geometry` = 이 폴더 기준 파일명 |

- ARCHITECTURE.md에는 `resources/venues/`로 적혀 있지만, **renderer `public/venues/`로 옮겼다.** Vite가 개발 중에는 그대로 서빙하고 빌드 때 `out/renderer/venues/`로 복사하므로 main 프로세스 IPC나 `asarUnpack` 없이 개발과 패키지 앱에서 같은 코드로 읽는다.
- 로더는 `new URL('venues/<file>', document.baseURI)`를 `fetch`한다. 개발 중에는 `http://localhost:…`, 패키지 앱에서는 `file://…/out/renderer/index.html` 기준 경로가 된다. Electron 44에서 앱과 같은 CSP(`default-src 'self'`)로 `file://` fetch가 되는 것을 확인했다.
- main 프로세스에서 메타데이터가 필요하면 `out/renderer/venues/index.json`을 읽으면 된다(asar 안).

## 2. 좌표계

- **장소 로컬 좌표**: x = 동쪽, y = 위쪽, z = **남쪽**(three.js 기본, 오른손 좌표계). 단위는 미터.
- 원점은 `Venue.lat/lon`이다. y = 0은 장소 기준면이고, 그 해발고도는 지오메트리 파일의 `elevation0`(m)에 있다.
  - 평지 장소(nodeul, yeouido, jamsil, banpo, ddp): 지면 = 수면 = y 0. 한강 둔치와 제방 높이 차이는 모델링하지 않았다.
  - 지형 장소(namsan, gwanghwamun): `terrain` 높이장을 쓴다. y = 해발고도 − `elevation0`이고 `elevation0`은 원점의 DEM 값이다(남산은 원점이 N서울타워라서 도심이 약 −200 m에 있다).
- **투영**: 원점에서의 국소 접평면이다. 등장방형 근사에 WGS84 자오선·묘유선 곡률반경을 쓴다.
  `x = (lon−lon0)·kx`, `z = −(lat−lat0)·kz`, `kx = (π/180)·N·cos φ0`, `kz = (π/180)·M`.
  반경 3 km 안에서는 오차가 0.5 m 미만이다. Python(`bake.py Frame`)과 TS(`core/geo/projection.ts`)가 같은 식을 쓰며, `tests/geo`에서 두 구현이 일치하는지와 표준 위도 1° 길이 급수와 맞는지를 검사한다.
- **쇼 좌표(Show frame)**: `Venue.showOrigin`을 (0,0,0)으로 옮긴 좌표다. `Formation.positions`와 `ShowPlan`이 이 좌표를 쓴다.
  - `showOrigin`은 **쇼 박스 바닥면 중심**이다. 박스는 x ±width/2, y 0..height, z ±depth/2 범위이고 기본값은 300 × 150 × 60 m다.
  - `<VenueScene anchor="show">`(기본값)는 장소 전체를 −showOrigin만큼 옮겨 그린다.
  - 관람 시점과 카메라 프리셋은 `toShowFrame(venue, p)`로 변환하고, 드론 위치를 위경도로 바꿀 때는 `showToLatLon(venue, p)`를 쓴다(`.skyc` 등 내보내기용).
- `Venue.airspace[].polygon`도 **장소 로컬 [x, z] 미터**다. `Venue`의 다른 기하 필드와 같은 기준이다.

## 3. `index.json` — `Venue[]`

`shared/types.ts`의 `Venue`를 그대로 따른다.

| 필드 | 내용 |
| --- | --- |
| `showOrigin` | 실제 쇼가 열릴 만한 수면이나 빈 공간(로컬 m). 베이크 단계에서 한강 장소는 수면 위인지 검증한다 |
| `viewpoints[]` | 실제 관람 지점 3~5곳. `position` = 지면 + 눈높이(교량·옥상은 그 높이), `target` = 쇼 박스 중심 높이(0.45·height) |
| `airspace[]` | 참고용 공역 메모 (§7) |

**관람 시점 자동 검증**(`bake.py`)
- 수면 위에 있으면 경고하고 가까운 물가 좌표를 알려 준다.
- 건물 안에 있으면 가장 가까운 도로로 옮긴다.
- 쇼 박스까지 시선이 건물에 가리면 경고한다.

현재 베이크에서 남은 경고는 없다. 단, 지형에 의한 가림은 검사하지 않는다.

## 4. `<id>.json` — 지오메트리 (format `aerolume-venue`, version 1)

큰 배열은 모두 **base64로 인코딩한 리틀엔디언 typed array**다. 좌표는 `q`(= 0.1 m) 단위 정수이고 반경은 3.2 km 이하로 제한한다.

```jsonc
{
  "format": "aerolume-venue", "version": 1, "id": "nodeul",
  "origin": { "lat": 37.5176, "lon": 126.9583 }, "radius": 2000,   // 원형 클립 반경 m
  "elevation0": 12.3,            // y=0의 해발고도(m, DEM)
  "q": 0.1,                      // int16 좌표 1 = 0.1 m
  "attribution": "© OpenStreetMap contributors (ODbL 1.0 …) · Elevation: AWS Terrain Tiles / Mapzen (SRTM …)",
  "source": { "osm": "<geofabrik url>", "osmTimestamp": "…", "dem": "…|null", "baked": "YYYY-MM-DD" },
  "waterY": 0,                   // 평지 장소 수면 높이, 지형 장소는 null(폴리곤별로 지면 최저점 + 0.3)
  "buildings": { "xz": i16[], "rings": u32[], "polys": u16[], "count": n, "height": u16[] /*q*/, "kind": u8[] },
  "water":     { "xz": i16[], "rings": u32[], "polys": u16[], "count": n },
  "roads":     { "xz": i16[], "lines": u32[], "count": n, "cls": u8[] },        // 0 고속·간선, 1 primary, 2 secondary, 3 tertiary
  "bridges":   { "xz": i16[], "lines": u32[], "count": n, "y": i16[] /*q, 정점별 상판 높이*/, "width": u8[] /*m*/, "rail": u8[] },
  "landcover": { "n": 512, "size": 2R, "green": u8[n*n], "water": u8[n*n] },   // 행 = z(북→남), 열 = x(서→동), 셀 중심 샘플
  "terrain":   { "n": 257, "size": 2R, "h": i16[n*n] /*q*/ } | null,          // 행 = z, 열 = x, 가장자리 포함 격자
  "landmarks": [ … ],   // 반경 안의 절차적 랜드마크
  "far":       [ … ]    // 반경 밖(16 km 이내)의 랜드마크와 남산 실루엣(hill)
}
```

- **PolySet**: `xz`는 모든 링의 정점을 이어 붙인 배열이다(링은 열린 형태로, 끝점을 반복하지 않는다). `rings[i]`는 i번째 링의 정점 수, `polys[p]`는 p번째 폴리곤의 링 수다(첫 링이 외곽, 나머지는 구멍). 링 방향은 베이크에서 외곽 CCW로 맞추지만, 런타임은 부호 면적으로 다시 판정하므로 방향에 의존하지 않는다.
- **LineSet**: `lines[i]`는 i번째 선의 정점 수다.
- 건물 높이 우선순위:
  1. `height`
  2. `building:levels × 3.3 + 1`
  3. 유형·면적 휴리스틱. 아파트 12–25층, 빌라 3–6층, 주택 6–10 m 등이며 OSM id 해시로 결정적으로 흔든다.
  4. 이름 오버라이드(`NAME_OVERRIDES`)
- 건물 `kind`(셰이더 스타일, `BuildingKind` enum):

| 값 | 이름 | 의미 |
| --- | --- | --- |
| 0 | Residential | 주거: 따뜻한 창 위주 |
| 1 | Office | 업무·상업: 촘촘한 커튼월, 1층 상점 |
| 2 | Culture | 노들섬 복합문화공간 등 따뜻한 유리 |
| 3 | Dim | 창고·산업: 거의 소등 |
| 4 | Sleek | 롯데월드타워 |
| 5 | Gold | 63빌딩 |
| 6 | Media | LED 미디어 파사드: 세빛섬 등 수상 구조물, DDP |
| 7 | Floodlit | N서울타워 |
| 8 | Heritage | 고궁·성문: 아래에서 위로 비추는 투광 |

- **landmarks.type**
  - `lotteTower`, `tower63`, `nSeoulTower`: `{x, y, z, rotY, height}`. OSM 이름 검색으로 위치와 방향을 보정하고, 해당 자리의 OSM 외곽선은 제거한다.
  - `archBridge`: `{a:[x,z], b:[x,z], y, width, count}`. 한강대교 중 노들섬–노량진 구간의 수면 위 부분이며 쌍둥이 교량마다 하나씩 생성한다.
  - `rainbowFountain`: `{a, b, y, width}`. 반포대교 `man_made=bridge` 외곽선의 수면 위 부분에서 만든다.
  - `hill`: `{x, y, z, height, sigma}`. 먼 N서울타워 아래에 놓는 가우시안 남산 실루엣이다.

## 5. 데이터 출처와 처리

| 항목 | 실제 사용한 출처 | 처리 |
| --- | --- | --- |
| 건물·수면·녹지·도로·교량 | **OpenStreetMap — Geofabrik `south-korea-latest.osm.pbf`** (2026-11-30 기준, 약 293 MB) | pyosmium 한 번 순회(약 45초), 장소별 bbox 추출 → 로컬 투영 → 원형 클립 → 단순화(건물 0.4 m, 수면 1.5 m, 도로 1.5 m) |
| 지형 | **AWS Terrain Tiles (Mapzen terrarium, z13 ≈ 15 m/px, 한국은 SRTM 기반)** `s3.amazonaws.com/elevation-tiles-prod` | 257² 격자 샘플링 후 σ = 1.2셀 가우시안 블러(SRTM은 표면모델이라 건물 요철 완화). 남산·광화문 지형과 먼 랜드마크 기반 높이에 사용 |

- Overpass API는 작업 당일 과부하(502 "at capacity")였다. 그래서 Geofabrik 추출본을 쓰고 Overpass나 Overture는 쓰지 않았다. 다운로드는 지수 백오프로 재시도하고, 개인정보가 없는 일반 User-Agent를 보낸다.
- 사용한 OSM 태그:
  - 건물: `building`, `height`, `building:levels`, `historic`(동상·기념물은 제외), `layer`(음수는 지하로 보고 제외)
  - 수면: `natural=water`, `water=*`, `waterway=riverbank|dock`, `landuse=reservoir|basin`
  - 녹지: `leisure=park|garden|…`, `landuse=grass|forest|…`, `natural=wood|scrub|…`
  - 도로: `highway=motorway…tertiary`, 터널은 제외
  - 교량: `bridge=*`이면서 수면 위 40 m 이상인 도로·철도 선
  - 교량 이름: `bridge:name`, 반포대교·한강대교는 `man_made=bridge` 외곽선
- 교량 상판 높이: 수면 위는 10 m + 6 m·(layer−1)이고 잠수교는 2 m다. 육지 쪽은 수면에서 멀어질수록 6 % 경사로 내려온다.

## 6. 저작권 표시 (필수)

- 화면 표시 문자열: `OSM_ATTRIBUTION = '© OpenStreetMap contributors'`(`core/geo`에서 export). 전체 문구는 각 지오메트리 파일의 `attribution` 필드에 있다. 3D 뷰 구석이나 About 화면에 반드시 표시해야 한다.
- `venues/*.json`은 OSM의 **파생 데이터베이스**이므로 ODbL 1.0 조건으로 배포해야 한다. 재생성 수단으로 `tools/venues/bake.py`를 함께 제공한다.
- 지형: "Elevation: AWS Terrain Tiles / Mapzen — SRTM (NASA/USGS)".

## 7. 공역 메모 (참고용, 법적 허가 아님)

`airspace`는 안전 패널에 보여 주는 **참고 자료**이며 비행 허가나 법률 자문이 아니다.

| 메모 | 내용 |
| --- | --- |
| P-73 | 2022년 용산 이전 때 재설정되었고, 이후 청와대 복귀 추진으로 다시 바뀌었거나 바뀌는 중일 수 있다. 경계는 그리지 않고 청와대·용산 대통령실까지의 근사 거리만 적는다. 문구: "드론원스톱(drone.onestop.go.kr)에서 반드시 확인" |
| CTR | 김포공항·서울공항(성남) 기준점을 중심으로 한 반경 9.3 km 근사 원(polygon)과 안/밖 여부. 잠실은 서울공항 관제권 근사 원 **안쪽**이다 |
| 공통 | 150 m 고도 규칙, 야간·군중 상공 특별비행승인, 서울 도심 비행금지·제한구역(R-75 등), 한강공원 사용 허가, 법적 고지 |

실제 비행 전에는 국토교통부·지방항공청·수도방위사령부·관할 지자체 승인이 필수다.

## 8. 런타임 API (`@renderer/core/geo`)

```ts
listVenues(): Promise<Venue[]>                       // index.json (캐시)
loadVenue(id): Promise<{ venue: Venue; geometry: VenueGeometry }>   // 디코드된 typed array (캐시)
geoFrame(lat0, lon0) / latLonToLocal(f, lat, lon, alt?) / localToLatLon(f, [x,y,z])
venueLatLonToLocal(venue, lat, lon, alt?) / venueLocalToLatLon(venue, p)
toShowFrame(venue, p) / showToLatLon(venue, p)        // 쇼 좌표 ↔ 로컬/위경도
groundHeight(geometry, x, z)                          // 지형 높이(평지는 0)
buildVenueObject(geometry, { sky? }) → { group, update(time, pxScale), dispose() }
<VenueScene venueId="nodeul" anchor?="show"|"venue" sky?={true} onLoaded? />   // R3F <Canvas> 안에서 사용
<SplatLayer url=".../scene.spz" | fileBytes+fileName position? rotation?=[π,0,0] scale? onLoad? onError? />
useVenue(id): LoadedVenue | null
```

- **렌더링**:
  - 재질별로 draw call 하나씩 쓴다: 건물 1, 수면 1, 지면(먼 도시 링 포함) 1, 도로·교량 상판 1, 교량 구조 1, 광원 Points 1, 수면 반사 Points 1, 하늘 1, 랜드마크 몇 개.
  - 창문은 셰이더가 만든다(층고·열 간격 격자, 해시로 점등, 45초마다 일부 변화, 원거리는 fwidth 평균으로 모아레 방지).
  - 60 m 이상 건물에는 적색 항공장애등을 달고 90 m 이상은 점멸시킨다.
  - 수면은 애니메이션 노멀, 프레넬 하늘 반사, 반짝임으로 표현한다. 광원 반사는 카메라 기준 거울상 위치에 세로 줄무늬로 그린다.
  - 도로에는 차량 헤드라이트·미등 흐름과 가로등을 그린다.
  - 반경 밖에는 절차적 원거리 도시 불빛을 깐다.
- **카메라**: `far` ≥ 20000을 권장한다(ShowCanvas 기본값).
- **SplatLayer**: Spark 2.4의 `SplatMesh`를 쓰고 `SparkRenderer`는 씬당 하나를 참조 카운트로 공유한다. `.ply/.spz/.splat/.ksplat/.sog`를 읽는다. 기본 회전 [π,0,0]은 COLMAP/Inria 계열 출력(y-down)을 보정하는 값이다.

## 9. 다시 만들기

```bash
cd tools/venues
pip install -r requirements.txt          # numpy shapely>=2.1 requests pillow osmium>=4
python bake.py                           # (최초) pbf 다운로드 → 추출 캐시 → 7개 장소 베이크
python bake.py --only nodeul             # 한 장소만 다시 베이크 (추출 캐시 재사용, 수 초)
python bake.py find '물빛|달빛'          # 장소 근처 OSM 이름 검색 → 관람 시점 좌표 고르기
python bake.py --refresh                 # 최신 OSM으로 다시 받기
```

- 원본 다운로드는 `tools/venues/.cache/`에 저장된다(gitignore). 장소·관람 시점·쇼 위치 설정은 `bake.py` 상단의 `VENUES`다.
- 검증:
  - `npx vitest run tests/geo`
  - 미리보기: `npx vite --config tests/geo/preview/vite.config.ts`로 띄운 뒤 `/?venue=nodeul&vp=nodeul-madang`
  - 스크린샷: `electron tests/geo/preview/shoot.cjs <outDir> nodeul:aerial …`

## 10. 알려진 한계

- OSM 건물 커버리지가 고르지 않다(잠실 일부 단지 등). 높이·층수 태그는 장소에 따라 약 13–30 %만 있고 나머지는 휴리스틱이다.
- `building:part`(복합 형상)는 쓰지 않는다. 롯데월드타워·63빌딩·N서울타워 외 랜드마크는 외곽선 압출이다.
- 한강대교 아치 개수는 구간 길이 ÷ 72 m로 정한 양식화 값이다.
- 평지 장소는 제방·둔치 단차가 없다.
- SRTM 기반 DEM은 해상도가 약 30 m이고 도심 요철이 섞여 있다.
- 수면 반사는 광원만 반사하는 근사다(건물이나 드론의 실제 반사상은 없다).
