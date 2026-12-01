# 서울 장소(Venue) 3D 데이터 형식 v2

> 담당: 서울 3D 장소 레이어. 계약 타입은 `app/src/shared/types.ts`의 `Venue`(변경 금지), 런타임 코드는 `app/src/renderer/src/core/geo/`, 베이크 스크립트는 `tools/venues/bake.py`.

## 1. 파일 위치 (결정 사항)

| 파일 | 위치 | 비고 |
| --- | --- | --- |
| 장소 메타데이터 `index.json` (`Venue[]`) | `app/src/renderer/public/venues/index.json` | |
| 장소 지오메트리 `<id>.json` | `app/src/renderer/public/venues/<id>.json` | `Venue.geometry` = 이 폴더 기준 파일명 |
| 서울 원거리(far field) | `app/src/renderer/public/venues/far/seoul-far.json` + `seoul-far.webp` | 모든 장소가 공유 (§5) |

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

`showSites`(장소마다 이륙·쇼 지점 4곳)와 `bakedShowOrigin`은 `tools/venues/sites.py`가 베이크 결과에서 계산해 덧붙인다.
`bake.py`가 끝날 때 자동으로 실행하며, 여러 번 실행해도 결과가 같다(멱등). 광화문은 경복궁(문화재 구역)을 피해 기본 지점이 열린송현 녹지광장으로 바뀐다.

## 4. `<id>.json` — 지오메트리 (format `aerolume-venue`, version 2)

큰 배열은 모두 **base64로 인코딩한 리틀엔디언 typed array**다. 좌표는 `q`(= 0.1 m) 단위 정수이고 반경은 3.2 km 이하로 제한한다.
v2는 v1에 필드만 더한 형식이며 런타임은 v1·v2를 모두 읽는다.

```jsonc
{
  "format": "aerolume-venue", "version": 2, "id": "nodeul",
  "origin": { "lat": 37.5176, "lon": 126.9583 }, "radius": 2000,   // 원형 클립 반경 m
  "elevation0": 12.3,            // y=0의 해발고도(m, DEM)
  "q": 0.1,                      // int16 좌표 1 = 0.1 m
  "attribution": "© OpenStreetMap contributors (ODbL 1.0 …) · Elevation: AWS Terrain Tiles / Mapzen (SRTM …)",
  "source": { "osm": "<geofabrik url>", "osmTimestamp": "…", "dem": "…|null", "baked": "YYYY-MM-DD" },
  "waterY": 0,                   // 평지 장소 수면 높이, 지형 장소는 null(폴리곤별로 지면 최저점 + 0.3)
  "buildings": { "xz": i16[], "rings": u32[], "polys": u16[], "count": n,
                 "height": u16[] /*q, 지면에서 꼭대기까지*/, "base": u16[] /*q, v2: building:part min_height*/, "kind": u8[] },
  "water":     { "xz": i16[], "rings": u32[], "polys": u16[], "count": n },
  "roads":     { "xz": i16[], "lines": u32[], "count": n, "cls": u8[] },        // 0 고속·간선, 1 primary, 2 secondary, 3 tertiary
  "bridges":   { "xz": i16[], "lines": u32[], "count": n, "y": i16[] /*q, 정점별 상판 높이*/, "width": u8[] /*m*/, "rail": u8[] },
  "landcover": { "n": 512, "size": 2R, "green": u8[n*n], "water": u8[n*n],
                 "trees": u8[n*n] /*v2: 255 숲, 110 공원, 0 없음*/ },            // 행 = z(북→남), 열 = x(서→동), 셀 중심 샘플
  "terrain":   { "n": 257, "size": 2R, "h": i16[n*n] /*q*/ } | null,          // 행 = z, 열 = x, 가장자리 포함 격자
  "landmarks": [ … ],   // 반경 안의 절차적 랜드마크
  "far":       [ … ]    // 반경 밖(16 km 이내)의 롯데월드타워·63빌딩·N서울타워 (안개를 받지 않는 상징물)
}
```

- **PolySet**: `xz`는 모든 링의 정점을 이어 붙인 배열이다(링은 열린 형태로, 끝점을 반복하지 않는다). `rings[i]`는 i번째 링의 정점 수, `polys[p]`는 p번째 폴리곤의 링 수다(첫 링이 외곽, 나머지는 구멍). 링 방향은 베이크에서 외곽 CCW로 맞추지만, 런타임은 부호 면적으로 다시 판정하므로 방향에 의존하지 않는다.
- **LineSet**: `lines[i]`는 i번째 선의 정점 수다.
- **건물 높이** (태그가 있으면 그대로, 없으면 서울형 휴리스틱):
  1. `height` 태그
  2. `building:levels` × 층고(아파트 2.9 m, 업무 3.8 m, 기타 3.2 m) + 1.5 m
  3. 아파트: `building=apartments`, 단지명(아파트·단지·래미안·자이·e편한세상·힐스테이트·푸르지오·아이파크·롯데캐슬·더샵·주공 …), 동 번호(101동·1203), 또는 이름이 그런 `landuse=residential` 단지 안의 건물.
     **단지마다 층수 하나**(12–35층, 일부 주공은 5층)에 동마다 ±2층을 두어, 같은 높이의 판상형이 줄지어 선다.
  4. 업무·상업(`landuse=commercial` 포함): 면적별 3–20층. 도심 업무지구(여의도·광화문/종로/을지로·테헤란로·잠실·용산·서울역)는 1.6배, 최대 45층.
  5. 저층 주거(다세대·다가구·빌라): 3–5층(+필로티), 큰 필지는 5–8층. 학교·관공서는 3–6층.
  6. `building:part`(높이 있는 3D 부분)가 외곽선 면적의 50 % 이상을 덮으면 외곽선 대신 부분들을 `base`(min_height)부터 쌓는다.
  7. 이름 오버라이드(`NAME_OVERRIDES`).
- 건물 `kind`(셰이더 스타일, `BuildingKind` enum):

| 값 | 이름 | 의미 |
| --- | --- | --- |
| 0 | Residential | 저층 주거: 작은 창, 1층 상점 |
| 1 | Office | 업무·상업: 유리 커튼월(밤하늘 반사), 층 단위 점등, 슬래브 라인 |
| 2 | Culture | 노들섬 복합문화공간 등 따뜻한 유리, 옥상 테라스 줄조명 |
| 3 | Dim | 창고·산업: 거의 소등 |
| 4 | Sleek | 롯데월드타워 |
| 5 | Gold | 63빌딩(금빛 유리 반사) |
| 6 | Media | LED 미디어 파사드: 세빛섬 등 수상 구조물 |
| 7 | Floodlit | N서울타워(색이 천천히 바뀌는 투광, 전망대 창) |
| 8 | Heritage | 고궁·성문: 아래에서 위로 비추는 투광 |
| 9 | Panel | DDP: 알루미늄 패널, 점 LED, 하부 투광 |
| 10 | Apartment | 아파트: 발코니 난간 띠, 계단실 세로 조명, 단지 절반쯤은 옥상 LED 크라운 |

- **landmarks.type**
  - `lotteTower`, `tower63`, `nSeoulTower`: `{x, y, z, rotY, height}`. OSM 이름 검색으로 위치와 방향을 보정하고, 해당 자리의 OSM 외곽선은 제거한다.
    - 롯데월드타워: 둥근 정사각 단면이 가늘어지고, 네 면의 솔기가 빛나며, 497–555 m는 열린 다이아그리드 왕관이다.
    - 63빌딩: 가늘고 긴 육각 평면이 위로 좁아지며, 계단식 크라운과 안테나가 있다.
    - N서울타워: 기단 건물, 샤프트, 2단 전망대 드럼, 안테나다.
  - `archBridge`: `{a:[x,z], b:[x,z], y, width, count}`. 한강대교 중 노들섬–노량진 구간의 수면 위 부분이며 쌍둥이 교량마다 하나씩 생성한다. 아치 리브, 행어, 리브 사이 상부 브레이싱, 조명을 그린다.
  - `rainbowFountain`: `{a, b, y, width}`. 반포대교 `man_made=bridge` 외곽선의 수면 위 부분에서 만든다.
  - `loft`(v2, DDP): `{y, kind, height, levels:[{y, ring:[[x,z]…]}]}`. OSM 외곽선을 같은 정점 수(128)로 재표본화한 링들이다. 72 %까지는 수직 벽이고, 그 위로 안쪽으로 줄어들며 둥근 지붕이 된다.

## 5. 데이터 출처와 처리

| 항목 | 실제 사용한 출처 | 처리 |
| --- | --- | --- |
| 건물·수면·녹지·도로·교량 | **OpenStreetMap — Geofabrik `south-korea-latest.osm.pbf`** (2026-11-30 기준, 약 293 MB) | pyosmium 한 번 순회(약 60초). 장소 bbox와 서울 원거리 영역을 함께 추출 → 로컬 투영 → 원형 클립 → 단순화(건물 0.4 m, 수면 1.5 m, 도로 1.5 m) |
| 지형 | **AWS Terrain Tiles (Mapzen terrarium, 한국은 SRTM 기반)** `s3.amazonaws.com/elevation-tiles-prod` | 장소: z13(≈15 m/px)을 257² 격자로. 원거리: z12를 512²(117 m) 격자로. 가우시안 블러(SRTM은 표면모델이라 건물 요철 완화) |

### 5.1 서울 원거리 `far/seoul-far.json` + `seoul-far.webp` (모든 장소 공유, 3.1 MB)

- 영역: 중심 37.545, 126.99에서 ±30 km(60 km 정사각형)이다. 모든 장소에서 20 km 이상 바깥까지 덮는다(북한산·도봉산·관악산·청계산·남한산성·인왕산/북악산).
- 좌표: 원거리 프레임 = 중심 기준 국소 접평면(x 동, z 남)이다. 런타임은 `latLonToLocal(venue.frame, center)`만큼 평행 이동한다(축척 차이는 20 km에서 약 10 m로 무시할 수준).

```jsonc
{ "format": "aerolume-far", "version": 1, "center": {"lat": 37.545, "lon": 126.99}, "half": 30000,
  "raster": { "file": "seoul-far.webp", "n": 2048 },        // 29 m/px, 무손실 WebP RGB
  "dem": { "n": 512, "h": i16[n*n] /*m ASL, 행 = z 북→남*/ },
  "buildings": { "count": 79815, "unit": 2.0, "x": i16[], "z": i16[] /*×unit m*/, "w": u8[], "d": u8[] /*m, 최소 외접 사각형*/,
                 "rot": u8[] /*긴 변 각도 ×π/256*/, "h": u8[] /*×unit m*/, "kind": u8[] } }
```

- 래스터 채널:
  - R: 밝힌 연면적 밀도(건물 면적 × 층수, 산업 30 %)
  - G: 간선도로(motorway–secondary)
  - B: 255 물 / 150 숲 / 80 공원
- 런타임 동작:
  - DEM 지형 위에 래스터를 입혀 9 m 셀마다 확률적으로 가로·창 불빛을 찍는다. 그래서 도시 불빛이 지평선까지 깔리고 산은 어둡게 남는다.
  - 높이 28 m 이상 건물(약 8만 동)은 인스턴스 블록으로 그리며, 장소 파사드 셰이더의 저비용 판을 쓴다. 90 m 이상에는 항공장애등을 단다.
  - 평지 장소는 반경 R에서 R+1.5 km 사이에서 DEM을 서서히 섞어, 평지 바닥과 단차 없이 이어진다.
- 같은 휴리스틱(§4)으로 원거리 블록 높이를 정하므로 반경 경계에서도 단지 층수가 일치한다(단지 OSM id로 결정).

- Overpass API는 작업 당일 과부하(502 "at capacity")였다. 그래서 Geofabrik 추출본을 쓰고 Overpass나 Overture는 쓰지 않았다. 다운로드는 지수 백오프로 재시도하고, 개인정보가 없는 일반 User-Agent를 보낸다.
- 사용한 OSM 태그:
  - 건물: `building`, `building:part`, `height`, `min_height`, `building:levels`, `building:min_level`, `historic`(동상·기념물은 제외), `layer`(음수는 지하로 보고 제외)
  - 단지·상업지: `landuse=residential`(단지명), `landuse=commercial|retail`
  - 수면: `natural=water`, `water=*`, `waterway=riverbank|dock`, `landuse=reservoir|basin`
  - 녹지·나무:
    - 숲(빽빽하게): `natural=wood`, `landuse=forest`
    - 공원(듬성듬성): `leisure=park|garden|nature_reserve`, `landuse=cemetery|recreation_ground`
    - 나무 없음: 잔디·운동장·광장(`landuse=grass`, `leisure=pitch|playground…`, `place=square`, `highway=pedestrian`), 물, 건물 아래
    - 런타임은 관람 시점에서 쇼까지의 시선 300 m 구간(폭 40 m)과 이륙장 반경 70 m를 비운다.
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
loadFarField(): Promise<FarField>                     // far/seoul-far.json + .webp (한 번만, 모든 장소 공유)
geoFrame(lat0, lon0) / latLonToLocal(f, lat, lon, alt?) / localToLatLon(f, [x,y,z])
venueLatLonToLocal(venue, lat, lon, alt?) / venueLocalToLatLon(venue, p)
toShowFrame(venue, p) / showToLatLon(venue, p)        // 쇼 좌표 ↔ 로컬/위경도
groundHeight(geometry, x, z)                          // 지형 높이(평지는 0)
buildVenueObject(geometry, { sky?, quality?, clear? }) → { group, uniforms, heavy, update(time, pxScale, buffer?), dispose() }
buildFarObject(far, geometry, uniforms, quality) → THREE.Group
<VenueScene venueId="nodeul" anchor?="show"|"venue" quality?="high"|"low" haze?={true} sky?={true} onLoaded?>
  {/* 자식은 같은 장소 프레임에 놓인다 */}
  <ModelLayer url="…/model.glb" | fileBytes fileName lat={37.5172} lon={126.958} alt? yawDeg? scale? />
</VenueScene>
<SplatLayer url=".../scene.spz" | fileBytes+fileName position? rotation?=[π,0,0] scale? onLoad? onError? />
useVenue(id), VenueContext
```

- **quality**
  - `'high'`(기본): 한강 평면 반사, 나무 최대 2만 그루, 원거리 블록 전부, 원거리 지형 512².
    - 평면 반사는 three `Reflector`로 버퍼 0.38배 해상도에서 장면 전체를 반사하므로 다리·도시 불빛·드론이 모두 비친다. 물결로 비틀고 세로로 번지게 한다.
    - 반사 패스에서는 원거리와 나무를 생략한다(`heavy`).
  - `'low'`: 셰이더 수면과 가짜 광원 줄무늬, 나무 5천 그루, 50 m 이상 원거리 블록만, 지형 256².
- **haze**: 마운트하는 동안 `scene.fog`를 수평선 색의 `FogExp2`(0.000085)로 바꾸고, 언마운트하면 원래대로 돌린다.
  롯데월드타워·63빌딩·N서울타워 원거리 상징물은 안개를 받지 않는다.
- **발광 예산**: 창·가로등·항공등 등 도시 발광은 휘도 0.5 이하로 잡았다(Simulate 블룸 임계값 0.55). 그래서 HDR 드론만 번진다.
  광원 스프라이트는 자체 헤일로를 그리므로 블룸 없이도 빛나 보인다. 전체 밝기는 `uniforms.uGlow`로 조절한다.
- **렌더링**:
  - 재질별로 draw call 하나씩 쓴다: 건물, 수면, 근거리 지면, 도로·교량 상판, 교량 구조, 나무(인스턴스), 광원, 원거리 지형, 원거리 블록, 원거리 광원, 하늘, 랜드마크 몇 개.
  - 창문은 셰이더로 만든다. 건물마다 층고와 창 간격이 다르고, 해시로 점등하며, 45초마다 일부가 바뀐다.
  - 멀리 있는 창은 2^k개 창을 한 점으로 묶는 LOD를 쓴다. 평균 밝기는 유지하면서 회색으로 뭉개지지 않고 점으로 남는다.
- **ModelLayer**: three `GLTFLoader`(Meshopt 지원)로 glb/gltf를 읽는다. `lat/lon`을 장소 투영으로 배치하고, `alt`가 없으면 지면 높이에 놓는다.
  `yawDeg`는 북쪽 기준 시계방향이다. S-Map·V-World 모델을 받으면 바로 넣을 수 있다.
  투영 좌표계(EPSG:5186 등)로 된 모델은 원점을 모델 중심으로 옮겨 내보내고 그 중심의 위경도를 준다. Draco 압축은 디코더 파일이 필요해 연결하지 않았다.
- **카메라**: `far` ≥ 30000을 권장한다(원거리가 20 km+).
- **SplatLayer**: Spark 2.4의 `SplatMesh`를 쓰고 `SparkRenderer`는 씬당 하나를 참조 카운트로 공유한다. `.ply/.spz/.splat/.ksplat/.sog`를 읽는다. 기본 회전 [π,0,0]은 COLMAP/Inria 계열 출력(y-down)을 보정하는 값이다.

### 8.1 성능 (RTX 5060 Laptop, ANGLE D3D11)

| 측정 | 결과 |
| --- | --- |
| 앱 Simulate, 2076×1251, 드론 300대 × 2곳 + 블룸, nodeul·yeouido | 60 fps (vsync 고정) |
| 미리보기, 2538×1332(≈1440p, 장치 배율 2), nodeul·yeouido | high·low 모두 16.7 ms/프레임 = 60 fps |
| 삼각형 수 (nodeul, high) | 약 164만 |

- 노트북은 내장 GPU로 실행될 수 있다. `shoot.cjs`는 `force_high_performance_gpu`를 켠다.

## 9. 다시 만들기

```bash
cd tools/venues
pip install -r requirements.txt          # numpy shapely>=2.1 requests pillow osmium>=4
python bake.py                           # (최초) pbf 다운로드 → 추출 캐시 → 원거리 + 7개 장소 → sites.py
python bake.py far                       # 서울 원거리만 (약 2분, terrarium z12 타일 캐시)
python bake.py --only nodeul             # 한 장소만 다시 베이크 (추출 캐시 재사용, 수 초) + sites.py
python bake.py find '물빛|달빛'          # 장소 근처 OSM 이름 검색 → 관람 시점 좌표 고르기
python bake.py --refresh                 # 최신 OSM으로 다시 받기
```

- 원본 다운로드와 추출 캐시(`extract.pkl`, `far.pkl`, `terrarium/`)는 `tools/venues/.cache/`에 저장된다(gitignore). 장소·관람 시점·쇼 위치 설정은 `bake.py` 상단의 `VENUES`다.
- 검증:
  - `npx vitest run tests/geo`(18개 테스트: 투영, 디코딩, 장면 생성, 원거리)
  - 미리보기: `npx vite --config tests/geo/preview/vite.config.ts`로 띄운 뒤 `/?venue=nodeul&vp=nodeul-madang`
    - 추가 파라미터: `&quality=low`, `&cam=x,y,z&look=x,y,z`, `&hide=trees,far-blocks`
  - 스크린샷·성능: `PERF=1 SCALE=2 W=1280 H=720 electron tests/geo/preview/shoot.cjs <outDir> nodeul:aerial[:extra]`

## 10. 알려진 한계

- 공식 텍스처 3D(S-Map, V-World, Google 3D Tiles)는 승인이나 키가 있어야 해서 쓰지 않았다. 대신 `ModelLayer`로 받은 모델을 바로 얹을 수 있게 해 두었다.
- OSM 건물 커버리지가 고르지 않다(원거리 영역 약 43만 동, 일부 단지·경기 지역 누락). 높이·층수 태그는 장소에 따라 약 13–30 %만 있고 나머지는 휴리스틱이다.
- 롯데월드타워·63빌딩·N서울타워·DDP·한강대교 아치는 절차적 근사다. 실측 형상이 아니다. 아치 개수는 구간 길이 ÷ 72 m다.
- 평지 장소는 제방·둔치 단차가 없다.
- SRTM 기반 DEM은 해상도가 약 30 m(원거리 117 m 격자)이고 도심 요철이 섞여 있다.
- 원거리 래스터는 29 m/px라서, 반경 경계 바로 밖을 가까이서 보면 흐릿하다.
- 평면 반사는 원거리 블록·나무를 생략하고, 물결 번짐은 화면 공간 근사다.
- 나무는 위치만 실제 녹지에서 오고, 수종·크기는 무작위다.
