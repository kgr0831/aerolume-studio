#!/usr/bin/env python3
"""Aerolume Studio - Seoul venue baker.

OSM (Geofabrik south-korea extract) + AWS Terrain Tiles (terrarium) -> compact venue JSON
in app/src/renderer/public/venues/. Format: docs/product/VENUE_FORMAT.md

  python bake.py                 # download (cached) + extract + bake all venues
  python bake.py --only nodeul   # bake one venue (extraction cache reused)
  python bake.py find 물빛        # list named OSM features near venues (for picking viewpoints)
  python bake.py far             # only the shared Seoul far field (far/seoul-far.json + .webp)
  python bake.py --refresh       # re-download OSM extract and re-extract
"""
import argparse, base64, json, math, pickle, random, re, subprocess, sys, time
from pathlib import Path

import numpy as np
import requests
import shapely
from shapely.geometry import LineString, Point, Polygon, MultiPolygon, box
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
CACHE = HERE / '.cache'
OUT = HERE.parents[1] / 'app' / 'src' / 'renderer' / 'public' / 'venues'
PBF_URL = 'https://download.geofabrik.de/asia/south-korea-latest.osm.pbf'
DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
UA = 'AerolumeVenueBaker/1.0 (open-data bake script; python-requests)'
FORMAT_VERSION = 2
Q = 0.1  # metres per stored coordinate unit (int16 -> +-3276 m)
ATTRIBUTION = ('© OpenStreetMap contributors (ODbL 1.0, openstreetmap.org/copyright) · '
               'Elevation: AWS Terrain Tiles / Mapzen (SRTM, NASA/USGS)')

# ---------------------------------------------------------------- projection (keep in sync with core/geo/projection.ts)
A_WGS84, E2_WGS84 = 6378137.0, 6.69437999014e-3


class Frame:
    """Local tangent plane: x east, y up, z SOUTH (three.js), metres, origin at (lat0, lon0)."""

    def __init__(self, lat0, lon0):
        self.lat0, self.lon0 = lat0, lon0
        p = math.radians(lat0)
        w = 1 - E2_WGS84 * math.sin(p) ** 2
        self.kx = math.radians(1) * A_WGS84 / math.sqrt(w) * math.cos(p)  # m per deg lon
        self.kz = math.radians(1) * A_WGS84 * (1 - E2_WGS84) / w ** 1.5  # m per deg lat

    def xz(self, lat, lon):
        return (lon - self.lon0) * self.kx, -(lat - self.lat0) * self.kz

    def latlon(self, x, z):
        return self.lat0 - z / self.kz, self.lon0 + x / self.kx

    def geom(self, g):  # shapely geometry in (lon, lat) -> (x, z)
        return shapely.transform(g, lambda c: np.column_stack(((c[:, 0] - self.lon0) * self.kx,
                                                               -(c[:, 1] - self.lat0) * self.kz)))


# ---------------------------------------------------------------- venues (lat/lon from OSM features, see `bake.py find`)
# viewpoint: (id, nameKo, lat, lon, eye height above local ground in m)
VENUES = [
    dict(id='nodeul', nameKo='노들섬', nameEn='Nodeul Island', lat=37.5176, lon=126.9583, radius=2000,
         show=(37.5183, 126.9500), terrain=False,  # open river west of the island, facing 여의도
         views=[('nodeul-madang', '노들섬 노들마당 (잔디마당)', 37.51826, 126.95697, 1.6),
                ('ichon', '이촌한강공원 (북단 강변)', 37.5240, 126.9536, 1.6),
                ('bridge', '한강대교 보행로 (노들섬~노량진 아치 구간)', 37.5150, 126.9590, 12.0),
                ('yongyang', '용양봉저정 공원 (노량진 언덕)', 37.51287, 126.95581, 25.0),
                ('noryangjin', '노량진 수산시장 옥상 높이', 37.5147, 126.9378, 25.0)]),
    dict(id='yeouido', nameKo='여의도 한강공원', nameEn='Yeouido Hangang Park', lat=37.5283, lon=126.9330, radius=2500,
         show=(37.5341, 126.9328), terrain=False,  # river in front of 물빛광장/이벤트광장, between 밤섬 and 마포대교
         views=[('mulbit', '여의도 물빛광장', 37.53084, 126.92907, 1.6),
                ('event-square', '여의도 한강공원 이벤트광장 (여의나루역)', 37.52730, 126.93330, 1.6),
                ('mapo-bridge', '마포대교 보행로', 37.5335, 126.9363, 14.0),
                ('mapo-bank', '건너편 마포 강변 (마포 한강공원)', 37.5370, 126.9440, 1.6),
]),
    dict(id='jamsil', nameKo='잠실 롯데월드타워·석촌호수', nameEn='Jamsil Lotte World Tower / Seokchon Lake',
         lat=37.5110, lon=127.1030, radius=2500, show=(37.5100, 127.1042), terrain=False,  # 석촌호수 동호
         views=[('seokchon-south', '석촌호수 동호 남측 산책로', 37.50953, 127.10420, 1.6),
                ('seokchon-east', '석촌호수 동호 동측 산책로', 37.51000, 127.10507, 1.6),
                ('seokchon-west', '석촌호수 서호 산책로', 37.5095, 127.0990, 1.6),
                ('lakeside-north', '석촌호수 동호 북측 산책로 (롯데월드타워 앞)', 37.51205, 127.10497, 1.6),
                ('tower-sky', '서울스카이 전망대 (롯데월드타워 118층)', 37.51253, 127.10250, 500.0)]),
    dict(id='banpo', nameKo='반포 한강공원·세빛섬', nameEn='Banpo Hangang Park / Some Sevit', lat=37.5115, lon=126.9960,
         radius=2000, show=(37.5140, 127.0000), terrain=False,  # river east of 반포대교: fountain + 세빛섬 in the foreground
         views=[('moonlight', '반포한강공원 달빛광장 동쪽 잔디 (달빛무지개분수 관람)', 37.51130, 126.99890, 1.6),
                ('sevit', '세빛섬 (가빛섬) 옥상', 37.51197, 126.99519, 30.0),
                ('jamsugyo', '잠수교 보행로', 37.51460, 126.99647, 5.0),
                ('seobinggo', '건너편 서빙고 강변 (이촌한강공원 동측)', 37.52075, 126.99823, 1.6)]),
    dict(id='namsan', nameKo='남산 N서울타워', nameEn='Namsan N Seoul Tower', lat=37.5512, lon=126.9882, radius=2200,
         show=(37.5522, 126.9885), show_agl=0.0, terrain=True,  # above the summit, visible all around
         views=[('palgakjeong', '남산 팔각정 광장', 37.55150, 126.98745, 1.6),
                ('south-photo', 'N서울타워 남측 포토아일랜드', 37.55045, 126.99118, 1.6),
                ('sowol', '소월정원', 37.55235, 126.98242, 1.6)]),
    dict(id='gwanghwamun', nameKo='광화문 광장', nameEn='Gwanghwamun Square', lat=37.5725, lon=126.9769, radius=2400,
         show=(37.5785, 126.9770), show_agl=0.0, terrain=True,  # over 경복궁 (no crowd below), 북악산 backdrop
         views=[('sejong', '광화문광장 세종대왕상 앞', 37.57289, 126.97691, 1.6),
                ('yisunsin', '광화문광장 이순신장군 동상', 37.57097, 126.97695, 1.6),
                ('sejong-center', '세종문화회관 앞 계단', 37.57260, 126.97665, 4.0),
                ('square-south-end', '광화문광장 남단 (세종로 사거리)', 37.56950, 126.97710, 1.6)]),
    dict(id='ddp', nameKo='동대문디자인플라자', nameEn='Dongdaemun Design Plaza (DDP)', lat=37.5665, lon=127.0095,
         radius=1800, show=(37.5665, 127.0100), show_agl=35.0, terrain=False,  # above the DDP roof
         views=[('ddp-east', 'DDP 디자인둘레길 (동측)', 37.56620, 127.01180, 1.6),
                ('heunginjimun', '흥인지문공원', 37.57215, 127.00896, 1.6),
                ('ogansu', '청계천 오간수문', 37.56977, 127.00987, 1.6)]),
]
SHOW_BOX = {'width': 300, 'height': 150, 'depth': 60}

# hero landmarks rendered procedurally (OSM footprint under them is removed); lat/lon refined from OSM by name.
HEROES = {
    'lotteTower': dict(lat=37.51253, lon=127.10250, height=555, name=r'롯데월드타워|Lotte World Tower'),
    'tower63': dict(lat=37.51975, lon=126.94033, height=249, name=r'63빌딩|63스퀘어|63 Square|63 Building'),
    'nSeoulTower': dict(lat=37.551169, lon=126.988227, height=236.7, name=r'남산서울타워|N ?서울타워|N Seoul Tower|남산타워'),
}
FAR_KM = 16.0  # heroes farther than the venue radius but within this are added as far landmarks
# name -> (height m, kind) overrides for well-known buildings with missing/odd OSM heights
NAME_OVERRIDES = [
    (r'파크원|Parc\.?1', None, 1), (r'동대문디자인플라자|Dongdaemun Design Plaza', 29, 6),
    (r'세빛섬|가빛섬|채빛섬|솔빛섬|예빛섬|Some Sevit|Floating Island', None, 6),
    (r'노들섬|Nodeul', None, 2), (r'국회의사당', 32, 8),
]
# building kinds (shader styles) - keep in sync with core/geo/venueData.ts BuildingKind
K_RES, K_OFFICE, K_CULTURE, K_DIM, K_SLEEK, K_GOLD, K_MEDIA, K_FLOOD, K_HERITAGE, K_PANEL, K_APT = range(11)

KEEP_KEYS = ('building', 'height', 'bridge:name', 'building:levels', 'name', 'name:en', 'name:ko', 'highway', 'railway', 'bridge',
             'tunnel', 'layer', 'lanes', 'width', 'oneway', 'natural', 'water', 'waterway', 'leisure', 'landuse',
             'place', 'man_made', 'tower:type', 'tourism', 'historic', 'heritage', 'amenity', 'shop', 'area',
             'building:part', 'min_height', 'building:min_level')
EXTRACT_KEYS = ('building', 'building:part', 'natural', 'waterway', 'water', 'leisure', 'landuse', 'highway', 'railway',
                'place', 'man_made', 'name', 'tourism', 'historic')

# Seoul-wide far field (shared by every venue): city light raster, tall-building blocks, DEM mountain ring
FAR_CENTER = (37.545, 126.99)  # lat, lon
FAR_HALF = 30000.0  # m: square of 60 km reaches ~20 km beyond every venue (북한산, 관악산, 남한산성 ...)
FAR_RASTER = 2048  # px (29 m/px) - R: lit floor-area density, G: major roads, B: water 255 / forest 150 / park 80
FAR_DEM_N = 512  # grid (117 m)
FAR_MIN_H = 28.0  # m: buildings at least this tall become instanced blocks in the far field
FAR_ROADS = {'motorway': 255, 'motorway_link': 200, 'trunk': 235, 'trunk_link': 190, 'primary': 190,
             'primary_link': 150, 'secondary': 130}

# apartment complexes: named residential landuse, brand names, or block numbers (101동, 1203)
APT_NAME = re.compile(r'아파트|APT|단지|래미안|자이|e편한|이편한|힐스테이트|푸르지오|아이파크|롯데캐슬|더샵|[Ss][Kk] ?뷰|위브|'
                      r'센트레빌|리센츠|엘스|트리지움|헬리오|파크리오|아크로|디에이치|주공|캐슬|팰리스|리버뷰|파크뷰|하이츠|'
                      r'맨션|한신|우성|현대\d|삼성\d|쌍용|대림|벽산|금호|한양|미성|진로|신동아|코오롱|두산|트라팰리스')
BLOCK_NAME = re.compile(r'^\s*(제\s*)?\d{1,4}\s*동\s*$|^\s*\d{3,4}\s*$|^\s*[A-Z가-힣]\s*동\s*$')
# business districts: office towers run taller (lat0, lon0, lat1, lon1)
CBD = [(37.519, 126.915, 37.532, 126.935),  # 여의도
       (37.562, 126.970, 37.575, 126.995),  # 광화문·종로·을지로
       (37.497, 127.020, 37.512, 127.065),  # 테헤란로
       (37.506, 127.095, 37.517, 127.110),  # 잠실
       (37.525, 126.960, 37.535, 126.975),  # 용산
       (37.550, 126.968, 37.560, 126.978)]  # 서울역


def in_cbd(lat, lon):
    return any(a <= lat <= c and b <= lon <= d for a, b, c, d in CBD)


# ---------------------------------------------------------------- download helpers
def http_get(url, dest=None, tries=7):
    """GET with exponential backoff on 429/5xx/timeouts. Streams to dest if given."""
    for i in range(tries):
        try:
            r = requests.get(url, headers={'User-Agent': UA}, timeout=180, stream=dest is not None)
            if r.status_code in (429, 500, 502, 503, 504):
                raise requests.HTTPError(f'HTTP {r.status_code}')
            r.raise_for_status()
            if dest is None:
                return r.content
            tmp = Path(str(dest) + '.part')
            with open(tmp, 'wb') as f:
                for chunk in r.iter_content(1 << 20):
                    f.write(chunk)
            tmp.replace(dest)
            return dest
        except requests.RequestException as e:
            if i == tries - 1:
                raise
            wait = min(300, 2 ** i * 3) * (0.75 + random.random() / 2)
            print(f'  {url}: {e} - retry in {wait:.0f}s', flush=True)
            time.sleep(wait)


def ensure_pbf(refresh=False):
    CACHE.mkdir(exist_ok=True)
    pbf = CACHE / 'south-korea-latest.osm.pbf'
    if refresh or not pbf.exists() or pbf.stat().st_size < 100e6:
        print('downloading', PBF_URL, flush=True)
        http_get(PBF_URL, pbf)
    return pbf


# ---------------------------------------------------------------- OSM extraction (one pass for all venues)
def venue_bbox(v, margin=600):
    fr = Frame(v['lat'], v['lon'])
    r = v['radius'] + margin
    return (v['lon'] - r / fr.kx, v['lat'] - r / fr.kz, v['lon'] + r / fr.kx, v['lat'] + r / fr.kz)


def far_frame():
    return Frame(*FAR_CENTER)


def far_bbox(margin=0.0):
    fr = far_frame()
    h = FAR_HALF + margin
    return (FAR_CENTER[1] - h / fr.kx, FAR_CENTER[0] - h / fr.kz, FAR_CENTER[1] + h / fr.kx, FAR_CENTER[0] + h / fr.kz)


def far_area_kind(t):
    if is_water(t):
        return 'water'
    if t.get('natural') == 'wood' or t.get('landuse') == 'forest':
        return 'forest'
    if is_green(t):
        return 'park'
    if t.get('landuse') == 'residential' and APT_NAME.search(t.get('name', '')):
        return 'complex'
    if t.get('landuse') in ('commercial', 'retail'):
        return 'commercial'
    return None


def extract(pbf, refresh=False):
    import osmium
    from osmium.filter import KeyFilter
    out = CACHE / 'extract.pkl'
    far_out = CACHE / 'far.pkl'
    if out.exists() and far_out.exists() and not refresh and out.stat().st_mtime > pbf.stat().st_mtime:
        return pickle.loads(out.read_bytes())
    boxes = {v['id']: venue_bbox(v) for v in VENUES}
    # hero points are also kept for far placement
    loose = {k: (h['lon'] - 0.01, h['lat'] - 0.01, h['lon'] + 0.01, h['lat'] + 0.01) for k, h in HEROES.items()}
    allb = {**boxes, **{'hero:' + k: b for k, b in loose.items()}}
    W = min(b[0] for b in allb.values()) - 0.03
    S = min(b[1] for b in allb.values()) - 0.03
    E = max(b[2] for b in allb.values()) + 0.03
    N = max(b[3] for b in allb.values()) + 0.03

    def hits(x0, y0, x1, y1):
        return [k for k, b in allb.items() if x0 <= b[2] and x1 >= b[0] and y0 <= b[3] and y1 >= b[1]]

    def near(lon, lat):
        return W <= lon <= E and S <= lat <= N

    FW, FS, FE, FN = far_bbox()

    def in_far(lon, lat):
        return FW <= lon <= FE and FS <= lat <= FN

    data = {k: {'areas': [], 'lines': [], 'nodes': []} for k in allb}
    far = {'bld': [], 'bld_tags': [], 'areas': [], 'roads': []}
    wkb = osmium.geom.WKBFactory()
    fp = osmium.FileProcessor(str(pbf)).with_locations().with_areas().with_filter(KeyFilter(*EXTRACT_KEYS))
    t0, n = time.time(), 0
    print('extracting (two passes over the pbf, a few minutes)...', flush=True)
    for o in fp:
        n += 1
        if n % 2_000_000 == 0:
            print(f'  {n:,} objects, {time.time() - t0:.0f}s', flush=True)
        try:
            if o.is_area():
                tags = o.tags
                isb = 'building' in tags
                fk = None if isb or 'building:part' in tags else far_area_kind(tags)
                venue_ok, far_ok = True, False
                if isb or 'building:part' in tags or o.from_way():
                    loc = next(iter(next(iter(o.outer_rings())))).location
                    venue_ok = near(loc.lon, loc.lat)
                    far_ok = in_far(loc.lon, loc.lat)
                    if not venue_ok and not (far_ok and (isb or fk)):
                        continue
                hexwkb = wkb.create_multipolygon(o)
                if isb and far_ok:
                    far['bld'].append(hexwkb)
                    far['bld_tags'].append((tags.get('building'), tags.get('height'), tags.get('building:levels'),
                                            tags.get('name', ''), o.orig_id(), bool(tags.get('historic'))))
                    if not venue_ok:
                        continue  # far-only building: stats are computed vectorised in far_prepare
                g = shapely.from_wkb(hexwkb)
                if fk:
                    x0, y0, x1, y1 = g.bounds
                    if x0 <= FE and x1 >= FW and y0 <= FN and y1 >= FS:
                        far['areas'].append((g, fk, tags.get('name', ''), o.orig_id()))
                if not venue_ok:
                    continue
                ks = hits(*g.bounds)
                if not ks:
                    continue
                rec = (g, {k: tags[k] for k in KEEP_KEYS if k in tags}, o.orig_id())
                for k in ks:
                    data[k]['areas'].append(rec)
            elif o.is_way():
                tags = o.tags
                if not ('highway' in tags or 'railway' in tags) or tags.get('area') == 'yes':
                    continue
                nds = o.nodes
                if len(nds) < 2:
                    continue
                probe = (nds[0], nds[len(nds) // 2], nds[-1])
                if tags.get('highway') in FAR_ROADS and tags.get('tunnel') not in ('yes',) and \
                        any(in_far(nd.lon, nd.lat) for nd in probe):
                    far['roads'].append((shapely.from_wkb(wkb.create_linestring(o)), FAR_ROADS[tags['highway']]))
                if not any(near(nd.lon, nd.lat) for nd in probe):
                    continue
                g = shapely.from_wkb(wkb.create_linestring(o))
                ks = hits(*g.bounds)
                if ks:
                    rec = (g, {k: tags[k] for k in KEEP_KEYS if k in tags}, o.id)
                    for k in ks:
                        data[k]['lines'].append(rec)
            elif o.is_node():
                if 'name' not in o.tags or not near(o.location.lon, o.location.lat):
                    continue
                lon, lat = o.location.lon, o.location.lat
                ks = hits(lon, lat, lon, lat)
                rec = (Point(lon, lat), {k: o.tags[k] for k in KEEP_KEYS if k in o.tags}, o.id)
                for k in ks:
                    data[k]['nodes'].append(rec)
        except (RuntimeError, StopIteration, shapely.errors.GEOSException):
            continue  # broken geometry
    print(f'extracted in {time.time() - t0:.0f}s:',
          {k: (len(d['areas']), len(d['lines']), len(d['nodes'])) for k, d in data.items()},
          f'far: {len(far["bld"]):,} buildings, {len(far["areas"]):,} areas, {len(far["roads"]):,} roads', flush=True)
    far_out.write_bytes(pickle.dumps(far_prepare(far), protocol=5))
    out.write_bytes(pickle.dumps(data, protocol=5))
    return data


def far_prepare(far):
    """vectorised footprint stats in the far frame (keeps the cache small: numbers, not geometry)"""
    fr = far_frame()
    proj = lambda c: np.column_stack(((c[:, 0] - fr.lon0) * fr.kx, -(c[:, 1] - fr.lat0) * fr.kz))
    g = shapely.transform(shapely.from_wkb(np.array(far['bld'], dtype=object)), proj)
    cen = shapely.get_coordinates(shapely.centroid(g))
    mrr = shapely.minimum_rotated_rectangle(g)
    w, d, rot = np.zeros(len(g)), np.zeros(len(g)), np.zeros(len(g))
    for i, r in enumerate(mrr):
        c = shapely.get_coordinates(r)
        if len(c) < 4:
            continue
        e1, e2 = c[1] - c[0], c[2] - c[1]
        l1, l2 = np.hypot(*e1), np.hypot(*e2)
        w[i], d[i] = max(l1, l2), min(l1, l2)
        e = e1 if l1 >= l2 else e2
        rot[i] = math.atan2(e[1], e[0])
    return {'x': cen[:, 0], 'z': cen[:, 1], 'area': shapely.area(g), 'w': w, 'd': d, 'rot': rot,
            'tags': far['bld_tags'],
            'areas': [(shapely.transform(a, proj), k, nm, i) for a, k, nm, i in far['areas']],
            'roads': [(shapely.transform(r, proj), v) for r, v in far['roads']]}


# ---------------------------------------------------------------- DEM (AWS terrain tiles, terrarium encoding)
def dem_sampler(z=13):
    from PIL import Image
    tiles = {}

    def tile(tx, ty):
        if (tx, ty) not in tiles:
            p = CACHE / 'terrarium' / str(z) / str(tx) / f'{ty}.png'
            if not p.exists():
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(http_get(DEM_URL.format(z=z, x=tx, y=ty)))
            a = np.asarray(Image.open(p).convert('RGB'), dtype=np.float64)
            tiles[(tx, ty)] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        return tiles[(tx, ty)]

    def sample(lat, lon):
        """bilinear elevation (m ASL); lat/lon numpy arrays."""
        lat, lon = np.atleast_1d(lat).astype(float), np.atleast_1d(lon).astype(float)
        n = 2 ** z * 256
        px = (lon + 180) / 360 * n - 0.5
        py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n - 0.5
        x0, y0 = np.floor(px).astype(int), np.floor(py).astype(int)
        fx, fy = px - x0, py - y0

        def at(X, Y):
            out = np.empty(X.shape)
            for i, (xx, yy) in enumerate(zip(X.ravel(), Y.ravel())):
                out.flat[i] = tile(xx // 256, yy // 256)[yy % 256, xx % 256]
            return out

        return ((at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
                (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy)

    return sample


def blur(a, sigma):
    r = int(sigma * 3)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    p = np.pad(a, r, mode='edge')
    p = np.apply_along_axis(lambda m: np.convolve(m, k, 'valid'), 0, p)
    return np.apply_along_axis(lambda m: np.convolve(m, k, 'valid'), 1, p)


# ---------------------------------------------------------------- tag helpers
def num(s):
    if s is None:
        return None
    m = re.match(r'\s*([0-9]+(?:\.[0-9]+)?)', str(s).replace(',', '.'))
    return float(m.group(1)) if m else None


def length_m(s):
    v = num(s)
    if v is None:
        return None
    return v * 0.3048 if ("'" in str(s) or 'ft' in str(s)) else v


def name_of(t):
    return ' '.join(t.get(k, '') for k in ('name', 'name:ko', 'name:en', 'bridge:name'))


def is_water(t):
    return (t.get('natural') == 'water' or t.get('waterway') in ('riverbank', 'dock') or 'water' in t
            or t.get('landuse') in ('reservoir', 'basin'))


def is_green(t):
    return (t.get('leisure') in ('park', 'garden', 'golf_course', 'nature_reserve', 'pitch', 'playground', 'common')
            or t.get('landuse') in ('grass', 'forest', 'recreation_ground', 'meadow', 'village_green', 'cemetery',
                                    'orchard', 'farmland', 'allotments')
            or t.get('natural') in ('wood', 'scrub', 'grassland', 'heath', 'wetland'))


def stable_rand(i):
    return ((i * 2654435761) % 2 ** 32) / 2 ** 32


LOW_PUBLIC = ('school', 'kindergarten', 'university', 'college', 'church', 'train_station', 'transportation',
              'government', 'civic', 'public', 'sports_hall', 'stadium')


def complex_floors(name, cid):
    """one storey count per apartment complex, so its blocks read as repeated rows of equal slabs"""
    if '주공' in (name or '') and stable_rand(cid) < 0.35:
        return 5  # pre-1990 low-rise 주공
    return [12, 15, 15, 18, 20, 20, 23, 25, 25, 28, 30, 35][int(stable_rand(cid * 13 + 5) * 12)]


def building_style(t, area, oid, ctx=None):
    """(height m, kind). Tagged height/levels are kept exact; otherwise Seoul heuristics by type, footprint,
    apartment complex membership (ctx['complex_floors']), commercial landuse and business district (ctx['cbd'])."""
    ctx = ctx or {}
    b = t.get('building', 'yes')
    r = stable_rand(oid)
    h = length_m(t.get('height'))
    lv = num(t.get('building:levels'))
    nm = t.get('name', '') or ''
    kind = K_RES
    if b in ('commercial', 'office', 'retail', 'hotel', 'hospital', 'mall', 'supermarket') + LOW_PUBLIC or 'shop' in t:
        kind = K_OFFICE
    elif b in ('industrial', 'warehouse', 'garage', 'garages', 'shed', 'roof', 'construction', 'service', 'parking',
               'carport', 'hut', 'storage_tank', 'greenhouse', 'kiosk', 'toilets'):
        kind = K_DIM
    if t.get('historic') or t.get('heritage') or b in ('temple', 'shrine', 'pagoda', 'gate', 'castle'):
        kind = K_HERITAGE
    apt = (b == 'apartments' or APT_NAME.search(nm) or BLOCK_NAME.match(nm)
           or (ctx.get('complex_floors') is not None and b in ('yes', 'residential')))
    if apt and kind == K_RES and area >= 200:
        kind = K_APT
    if h is None and lv:
        h = lv * (2.9 if kind == K_APT else 3.8 if kind == K_OFFICE else 3.2) + 1.5
    if h is None:
        if kind == K_HERITAGE:
            h = 8 + 4 * r
        elif kind == K_DIM:
            h = 4 + 4 * r
        elif kind == K_APT:  # 15-35-storey slabs; one storey count per complex, ±2 per block
            cf = ctx.get('complex_floors') or complex_floors(nm, oid)
            h = max(5, cf + round((r - 0.5) * 4)) * 2.9 + 2.5
        elif b in ('house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'cabin'):
            h = (2 + r) * 3.0
        elif b in LOW_PUBLIC:
            h = (3 + 3 * r) * 3.8
        elif kind == K_OFFICE or (ctx.get('commercial') and area > 400):
            kind = K_OFFICE
            fl = (3 + 3 * r if area < 300 else 5 + 7 * r if area < 1000 else 8 + 12 * r if area < 3000
                  else 4 + 10 * r)  # very large footprints are malls / podiums
            if ctx.get('cbd') and area > 300:
                fl = min(45, fl * 1.6 + 5)
            h = fl * 3.8 + 2
        else:  # 'yes'/residential low-rise: 다세대·다가구·빌라 3-5 floors (+ pilotis)
            fl = (3 + round(r) if area < 150 else 4 + round(r * 1.4) if area < 400 else 5 + 3 * r if area < 900
                  else 4 + 6 * r)
            h = fl * 2.9 + 1.5
    if kind == K_RES and h > 45:
        kind = K_APT if b in ('residential', 'apartments', 'dormitory') else K_OFFICE
    nm = name_of(t)
    for pat, oh, ok in NAME_OVERRIDES:
        if nm.strip() and re.search(pat, nm):
            h = oh or h
            kind = ok
    return max(3.0, min(h, 600.0)), kind


# ---------------------------------------------------------------- encoding
def b64(arr, dtype):
    return base64.b64encode(np.ascontiguousarray(arr, dtype=dtype).tobytes()).decode('ascii')


def qxz(coords):
    a = np.round(np.asarray(coords)[:, :2] / Q)
    assert np.abs(a).max() < 32767, 'coordinate out of int16 range; reduce radius'
    return a


def encode_polys(polys):
    """list[Polygon] -> {xz (int16 pairs, open rings), rings (uint32 vertex counts), polys (uint16 ring counts)}"""
    xz, rings, counts = [], [], []
    for p in polys:
        p = orient(p, 1.0)  # exterior CCW in (x, z) maths orientation, holes CW
        rs = [p.exterior, *p.interiors]
        kept = 0
        for ring in rs:
            c = np.asarray(ring.coords)[:-1]
            if len(c) < 3:
                continue
            xz.append(qxz(c))
            rings.append(len(c))
            kept += 1
        counts.append(kept)
    return {'xz': b64(np.concatenate(xz) if xz else np.zeros((0, 2)), '<i2'), 'rings': b64(rings, '<u4'),
            'polys': b64(counts, '<u2'), 'count': len(counts)}


def encode_lines(lines):
    xz = [qxz(np.asarray(l.coords)) for l in lines]
    return {'xz': b64(np.concatenate(xz) if xz else np.zeros((0, 2)), '<i2'), 'lines': b64([len(c) for c in xz], '<u4'),
            'count': len(xz)}


def polys_of(g):
    if g.is_empty:
        return []
    if isinstance(g, Polygon):
        return [g]
    return [p for p in getattr(g, 'geoms', []) if isinstance(p, Polygon) and not p.is_empty] + \
        [q for p in getattr(g, 'geoms', []) if not isinstance(p, Polygon) for q in polys_of(p)]


def lines_of(g):
    if g.is_empty:
        return []
    if isinstance(g, LineString):
        return [g]
    return [q for p in getattr(g, 'geoms', []) for q in lines_of(p)]


def resample_ring(p, m):
    """m points evenly spaced along the exterior, starting at the east-most vertex (keeps lofted rings aligned)"""
    c = np.asarray(orient(p, 1.0).exterior.coords)[:-1]
    k = int(np.argmax(c[:, 0]))
    ls = LineString(np.vstack([c[k:], c[:k + 1]]))
    return [ls.interpolate(i / m, normalized=True).coords[0] for i in range(m)]


def loft_landmark(g, height, kind, m=128):
    """organic massing (DDP): vertical walls, then the footprint shrinks smoothly into a rounded roof"""
    base = max(polys_of(g), key=lambda q: q.area).simplify(1.0)
    levels, last = [], base
    for f, off in ((0.0, 0), (0.72, 0), (0.86, -2.5), (0.95, -6), (1.0, -11)):
        p = base.buffer(off, join_style='round') if off else base
        p = max(polys_of(p), key=lambda q: q.area) if not p.is_empty else last
        last = p
        levels.append({'y': round(f * height, 2), 'ring': [[round(a, 1), round(b, 1)] for a, b in resample_ring(p, m)]})
    return {'type': 'loft', 'y': 0.0, 'kind': kind, 'height': height, 'levels': levels}


# ---------------------------------------------------------------- bake one venue
ROAD_CLASS = {'motorway': 0, 'motorway_link': 0, 'trunk': 0, 'trunk_link': 0, 'primary': 1, 'primary_link': 1,
              'secondary': 2, 'secondary_link': 2, 'tertiary': 3}
RAIL = ('rail', 'subway', 'light_rail')


def bake_venue(v, raw, hero_raw, dem):
    fr = Frame(v['lat'], v['lon'])
    R = v['radius']
    circle = Point(0, 0).buffer(R, 128)
    elev0 = float(np.round(dem(v['lat'], v['lon'])[0], 1))

    areas = [(fr.geom(g), t, i) for g, t, i in raw['areas']]
    lines = [(fr.geom(g), t, i) for g, t, i in raw['lines']]
    nodes = [(fr.geom(g), t, i) for g, t, i in raw['nodes']]

    # -- terrain (heightfield, y = ASL - elev0) for hilly venues
    terrain, hgrid = None, None
    if v['terrain']:
        n = 257
        xs = np.linspace(-R, R, n)
        X, Z = np.meshgrid(xs, xs)  # row = z (north -> south), col = x
        lat, lon = fr.latlon(X.ravel(), Z.ravel())
        H = blur(dem(lat, lon).reshape(n, n), 1.2) - elev0  # SRTM is a surface model: smooth building bumps
        hgrid = (xs, H)
        terrain = {'n': n, 'size': 2 * R, 'h': b64(np.round(H / Q), '<i2')}

    def ground(x, z):
        if hgrid is None:
            return np.zeros_like(np.asarray(x, float))
        xs, H = hgrid
        n, step = len(xs), xs[1] - xs[0]
        fx = np.clip((np.asarray(x) + R) / step, 0, n - 1.001)
        fz = np.clip((np.asarray(z) + R) / step, 0, n - 1.001)
        i, j = fz.astype(int), fx.astype(int)
        u, w = fx - j, fz - i
        return (H[i, j] * (1 - u) + H[i, j + 1] * u) * (1 - w) + (H[i + 1, j] * (1 - u) + H[i + 1, j + 1] * u) * w

    # -- water & green
    water = unary_union([g for g, t, _ in areas if is_water(t)] or [Polygon()]).buffer(0)
    water = water.intersection(circle).simplify(1.5)
    green = unary_union([g for g, t, _ in areas if is_green(t)] or [Polygon()]).buffer(0).intersection(circle)
    nl = 512
    xs = (np.arange(nl) + 0.5) / nl * 2 * R - R
    X, Z = np.meshgrid(xs, xs)
    shapely.prepare(green)
    gmask = shapely.contains_xy(green, X.ravel(), Z.ravel()).astype(np.uint8) * 255
    shapely.prepare(water)  # also used by the building / bridge passes below
    wmask = shapely.contains_xy(water, X.ravel(), Z.ravel()).astype(np.uint8) * 255
    landcover = {'n': nl, 'size': 2 * R, 'green': b64(gmask, 'u1'), 'water': b64(wmask, 'u1')}

    # -- heroes (local ones replace OSM footprints)
    landmarks, far, hero_pts = [], [], []
    for key, h in HEROES.items():
        lat, lon = h['lat'], h['lon']
        best, rot = None, 0.0
        for g, t, _ in hero_raw[key]['areas'] + hero_raw[key]['nodes']:
            if re.search(h['name'], name_of(t)) and ('building' in t or 'man_made' in t or 'tourism' in t):
                c = g.centroid
                if best is None or ('building' in t and g.area > best[1]):
                    best = ((c.y, c.x), g.area if 'building' in t else 0)
                    if 'building' in t and isinstance(g, (Polygon, MultiPolygon)):
                        mrr = np.asarray(g.minimum_rotated_rectangle.exterior.coords)
                        e = [mrr[1] - mrr[0], mrr[2] - mrr[1]]
                        e0 = max(e, key=lambda d: d[0] ** 2 + d[1] ** 2)  # long edge direction (lon/lat deg)
                        rot = math.atan2(e0[1] * Frame(lat, lon).kz, e0[0] * Frame(lat, lon).kx)
        if best:
            lat, lon = best[0]
        x, z = fr.xz(lat, lon)
        d = math.hypot(x, z)
        base = float(dem(lat, lon)[0]) - elev0 if (d > R or v['terrain']) else 0.0
        if d <= R:
            base = float(ground(x, z)) if v['terrain'] else 0.0
            # the tower stands on the summit; the smoothed DEM under-reads peaks
            if key == 'nSeoulTower' and v['terrain']:
                base = max(base, float(dem(lat, lon)[0]) - elev0 - 6)
            landmarks.append({'type': key, 'x': round(x, 1), 'z': round(z, 1), 'y': round(base, 1),
                              'rotY': round(-rot, 4), 'height': h['height']})
            hero_pts.append(Point(x, z))
        elif d <= FAR_KM * 1000:
            far.append({'type': key, 'x': round(x, 1), 'z': round(z, 1), 'y': round(base, 1),
                        'rotY': round(-rot, 4), 'height': h['height']})

    # -- buildings
    island = None
    for g, t, _ in areas:
        if t.get('place') in ('island', 'islet') and re.search('노들섬|Nodeul', name_of(t)):
            island = g
    # context for height heuristics: named apartment complexes, commercial landuse
    complexes = [(g, t.get('name', ''), oid) for g, t, oid in areas
                 if t.get('landuse') == 'residential' and APT_NAME.search(t.get('name', ''))]
    ctree = shapely.STRtree([c[0] for c in complexes]) if complexes else None
    commercial = unary_union([g for g, t, _ in areas if t.get('landuse') in ('commercial', 'retail')] or [Polygon()])
    shapely.prepare(commercial)

    def context(c):
        lat, lon = fr.latlon(c.x, c.y)
        ctx = {'cbd': in_cbd(lat, lon), 'commercial': commercial.contains(c)}
        if ctree is not None:
            hit = ctree.query(c, predicate='within')
            if len(hit):
                g, nm, cid = complexes[int(hit[0])]
                ctx['complex_floors'] = complex_floors(nm, cid)
        return ctx

    # DDP: lofted organic roof instead of an extruded footprint
    ddp = next((g for g, t, _ in areas if 'building' in t and re.search(r'동대문디자인플라자|Dongdaemun Design Plaza',
                                                                          name_of(t))), None)
    if ddp is not None and ddp.centroid.distance(Point(0, 0)) < R:
        landmarks.append(loft_landmark(ddp, 29.5, K_PANEL))
        hero_pts.append(ddp.centroid)

    # building:part (tagged 3D parts) replace their outline when they cover most of it
    parts = []
    for g, t, oid in areas:
        if 'building:part' in t and 'building' not in t and t.get('building:part') != 'no':
            ph = length_m(t.get('height')) or ((num(t.get('building:levels')) or 0) * 3.8 or None)
            if ph:
                mh = length_m(t.get('min_height')) or (num(t.get('building:min_level')) or 0) * 3.8
                parts.append((g, ph, mh, t, oid))
    ptree = shapely.STRtree([p[0] for p in parts]) if parts else None

    bpolys, bh, bk, bb = [], [], [], []

    def add_building(g, h, kind, base=0.0):
        for p in polys_of(g.simplify(0.4)):
            if p.area >= 12 and h > base:
                bpolys.append(p)
                bh.append(h)
                bk.append(kind)
                bb.append(base)

    for g, t, oid in areas:
        if 'building' not in t or t.get('building') in ('no', 'construction'):
            continue
        if t.get('historic') in ('monument', 'memorial') or t.get('layer', '0').startswith('-'):
            continue  # statues/plinths and underground halls (e.g. 세종이야기 under 광화문광장)
        c = g.centroid
        if c.x * c.x + c.y * c.y > R * R:
            continue
        if any(g.distance(p) < 8 for p in hero_pts) and g.area > 150:
            continue
        if ddp is not None and ddp.buffer(5).contains(c):
            continue
        h, kind = building_style(t, g.area, oid, context(c))
        if island is not None and island.contains(c) and kind in (K_RES, K_APT, K_OFFICE, K_DIM):
            kind = K_CULTURE
        if kind != K_HERITAGE and water.contains(c):
            kind = K_MEDIA  # floating structures (세빛섬 etc.) carry LED facades
        if ptree is not None:
            idx = [int(i) for i in ptree.query(g, predicate='intersects') if parts[int(i)][0].centroid.within(g)]
            if idx and sum(parts[i][0].area for i in idx) >= 0.5 * g.area:
                for i in idx:
                    pg, ph, mh, pt, pid = parts[i]
                    add_building(pg, ph, kind if kind not in (K_RES, K_APT) else K_OFFICE, mh)
                continue
        add_building(g, h, kind)
    buildings = encode_polys(bpolys)
    buildings['height'] = b64(np.round(np.asarray(bh) / Q), '<u2')
    buildings['base'] = b64(np.round(np.asarray(bb) / Q), '<u2')
    buildings['kind'] = b64(bk, 'u1')

    # trees: dense in woods/forest, scattered in parks; none on water or under buildings
    woods = unary_union([g for g, t, _ in areas if t.get('natural') == 'wood' or t.get('landuse') == 'forest']
                        or [Polygon()]).buffer(0).intersection(circle)
    parks = unary_union([g for g, t, _ in areas if t.get('leisure') in ('park', 'garden', 'nature_reserve')
                         or t.get('landuse') in ('cemetery', 'recreation_ground', 'village_green')]
                        or [Polygon()]).buffer(0).intersection(circle)
    open_ground = unary_union([g for g, t, _ in areas if t.get('landuse') in ('grass', 'meadow', 'village_green')
                               or t.get('leisure') in ('pitch', 'playground', 'golf_course', 'stadium', 'track',
                                                       'sports_centre')
                               or t.get('natural') in ('grassland', 'heath', 'sand', 'beach')
                               or t.get('place') == 'square' or t.get('highway') == 'pedestrian']
                              or [Polygon()]).buffer(0).intersection(circle)
    for geom in (woods, parks, open_ground):
        shapely.prepare(geom)
    px, pz = X.ravel(), Z.ravel()
    tmask = np.where(shapely.contains_xy(woods, px, pz), 255, np.where(shapely.contains_xy(parks, px, pz), 110, 0))
    tmask[shapely.contains_xy(open_ground, px, pz) & (tmask < 255)] = 0  # lawns, pitches, plazas stay open
    tmask[wmask > 0] = 0
    if bpolys:
        hit = shapely.STRtree(bpolys).query(shapely.points(px, pz), predicate='within')[0]
        tmask[hit] = 0
    landcover['trees'] = b64(tmask.astype(np.uint8), 'u1')

    # -- roads & bridges
    shapely.prepare(water)
    roads, rcls, bridges, bmeta = [], [], [], []
    for g, t, oid in lines:
        hw, rw = t.get('highway'), t.get('railway')
        if t.get('tunnel') in ('yes', 'building_passage', 'culvert') or t.get('layer', '0').startswith('-'):
            continue
        is_bridge = t.get('bridge') not in (None, 'no') and (hw in ROAD_CLASS or hw in (
            'unclassified', 'residential', 'service', 'footway', 'cycleway', 'pedestrian') or rw in RAIL)
        over = g.intersection(water).length if is_bridge else 0.0
        if is_bridge and over > 40:
            gi = g.intersection(circle.buffer(300))
            for ln in lines_of(gi):
                ln = ln.segmentize(15.0)
                c = np.asarray(ln.coords)
                pts = shapely.points(c[:, 0], c[:, 1])
                dist = np.where(shapely.contains(water, pts), 0.0, shapely.distance(water, pts))
                nm = name_of(t)
                deck = 2.0 if '잠수교' in nm else 10.0 + 6.0 * max(0, (num(t.get('layer')) or 1) - 1)
                y = np.maximum(0.3, deck - dist * 0.06) + ground(c[:, 0], c[:, 1])
                wd = num(t.get('width')) or ((num(t.get('lanes')) or 0) * 3.4 + 3) or None
                if not wd or wd < 4:
                    wd = 10.0 if rw else (13.0 if t.get('oneway') == 'yes' else 20.0)
                bridges.append((c, y))
                bmeta.append((min(wd, 40), 1 if rw else 0, nm.strip()))
            continue
        if hw in ROAD_CLASS:
            for ln in lines_of(g.intersection(circle)):
                if ln.length > 15:
                    roads.append(ln.simplify(1.5))
                    rcls.append(ROAD_CLASS[hw])
    road_enc = encode_lines(roads)
    road_enc['cls'] = b64(rcls, 'u1')
    bridge_enc = encode_lines([LineString(c) for c, _ in bridges])
    bridge_enc['y'] = b64(np.round(np.concatenate([y for _, y in bridges]) / Q) if bridges else [], '<i2')
    bridge_enc['width'] = b64([m[0] for m in bmeta], 'u1')
    bridge_enc['rail'] = b64([m[1] for m in bmeta], 'u1')

    # -- bridge landmarks: 한강대교 arches (노들섬 남측 구간), 반포대교 달빛무지개분수
    def water_pieces(pattern):
        out = []
        for (c, y), m in zip(bridges, bmeta):
            if re.search(pattern, m[2]):
                ln = LineString(c)
                for piece in lines_of(ln.intersection(water)):
                    if piece.length > 120:
                        out.append((piece, float(np.max(y)), m[0]))
        return out

    if island is not None:
        iz = island.centroid.y
        for piece, y, w in water_pieces('한강대교'):
            if piece.centroid.y > iz:  # z is south: the arch spans are between 노들섬 and 노량진
                a, b = piece.coords[0], piece.coords[-1]
                landmarks.append({'type': 'archBridge', 'a': [round(a[0], 1), round(a[1], 1)],
                                  'b': [round(b[0], 1), round(b[1], 1)], 'y': round(y, 1), 'width': w,
                                  'count': max(1, round(piece.length / 72))})
    for g, t, _ in areas:  # 반포대교: roads on it are named 반포대로/녹사평대로, so use the named bridge outline
        if t.get('man_made') == 'bridge' and t.get('name') == '반포대교':
            over = g.intersection(water)
            if over.area < 1000:
                continue
            mrr = np.asarray(over.minimum_rotated_rectangle.exterior.coords)
            e1, e2 = mrr[1] - mrr[0], mrr[2] - mrr[1]
            if np.hypot(*e1) < np.hypot(*e2):
                a, b, wv = (mrr[0] + mrr[1]) / 2, (mrr[2] + mrr[3]) / 2, np.hypot(*e1)
            else:
                a, b, wv = (mrr[1] + mrr[2]) / 2, (mrr[3] + mrr[0]) / 2, np.hypot(*e2)
            deck = 10.0 + 6.0 * max(0, (num(t.get('layer')) or 1) - 1)
            landmarks.append({'type': 'rainbowFountain', 'a': [round(a[0], 1), round(a[1], 1)],
                              'b': [round(b[0], 1), round(b[1], 1)], 'y': round(deck - 1, 1),
                              'width': round(float(wv), 1)})

    # -- venue metadata
    sx, sz = fr.xz(*v['show'])
    show_origin = [round(sx, 1), round(float(ground(sx, sz)) + v.get('show_agl', 0.0), 1), round(sz, 1)]
    if not v['terrain'] and not v.get('show_agl') and not water.contains(Point(sx, sz)):
        print(f'  WARN {v["id"]}: show origin not over water')
    target = [show_origin[0], show_origin[1] + SHOW_BOX['height'] * 0.45, show_origin[2]]
    views = []
    for vid, nm, lat, lon, eye in v['views']:
        x, z = fr.xz(lat, lon)
        if water.contains(Point(x, z)) and eye < 5:
            shore = water.boundary.interpolate(water.boundary.project(Point(x, z)))
            print(f'  WARN {v["id"]}/{vid}: viewpoint is over water; nearest shore ~ {fr.latlon(shore.x, shore.y)}')
        if eye < 30 and any(p.contains(Point(x, z)) and bh[i] > eye for i, p in enumerate(bpolys)):
            road = min(roads, key=lambda r: r.distance(Point(x, z)))  # step out onto the nearest mapped road
            q = road.interpolate(road.project(Point(x, z)))
            print(f'  {v["id"]}/{vid}: inside a building -> moved {Point(x, z).distance(q):.0f} m to the nearest road')
            x, z = q.x, q.y
        blocker = line_of_sight(bpolys, bh, (x, z, float(ground(x, z)) + eye), target)
        if blocker:
            print(f'  WARN {v["id"]}/{vid}: view to the show blocked by a {blocker[0]:.0f} m building {blocker[1]:.0f} m away')
        views.append({'id': vid, 'nameKo': nm, 'position': [round(x, 1), round(float(ground(x, z)) + eye, 1),
                                                            round(z, 1)], 'target': target})

    geo = {
        'format': 'aerolume-venue', 'version': FORMAT_VERSION, 'id': v['id'],
        'origin': {'lat': v['lat'], 'lon': v['lon']}, 'radius': R, 'elevation0': elev0, 'q': Q,
        'attribution': ATTRIBUTION, 'source': {'osm': PBF_URL, 'osmTimestamp': time.strftime(
            '%Y-%m-%d', time.gmtime((CACHE / 'south-korea-latest.osm.pbf').stat().st_mtime)),
            'dem': DEM_URL if v['terrain'] or far else None, 'baked': time.strftime('%Y-%m-%d')},
        'waterY': 0.0 if not v['terrain'] else None,
        'buildings': buildings, 'water': encode_polys(polys_of(water)), 'roads': road_enc, 'bridges': bridge_enc,
        'landcover': landcover, 'terrain': terrain, 'landmarks': landmarks, 'far': far,
    }
    venue = {'id': v['id'], 'nameKo': v['nameKo'], 'nameEn': v['nameEn'], 'lat': v['lat'], 'lon': v['lon'],
             'showOrigin': show_origin, 'showBox': dict(SHOW_BOX), 'viewpoints': views,
             'geometry': f'{v["id"]}.json', 'airspace': airspace_notes(v, fr)}
    stats = dict(buildings=len(bpolys), water=len(polys_of(water)), roads=len(roads), bridges=len(bridges),
                 landmarks=[l['type'] for l in landmarks], far=[f['type'] for f in far],
                 heights_tagged=sum(1 for g, t, _ in areas if 'building' in t and ('height' in t or 'building:levels' in t)))
    return venue, geo, stats


def line_of_sight(polys, heights, eye, target):
    """first building (height, distance) that rises above the eye->target sight line, or None"""
    x0, z0, y0 = eye
    tx, ty, tz = target
    seg = LineString([(x0, z0), (tx, tz)])
    total = seg.length
    hits = []
    for p, h in zip(polys, heights):
        if not seg.intersects(p) or p.contains(Point(x0, z0)):
            continue
        d = Point(x0, z0).distance(p)
        if h > y0 + (ty - y0) * d / total:
            hits.append((h, d))
    return min(hits, key=lambda t: t[1]) if hits else None


# ---------------------------------------------------------------- Seoul-wide far field (shared file)
def bake_far():
    """far/seoul-far.json + .webp: tall-building blocks, DEM mountain ring, city-light raster (see VENUE_FORMAT.md)"""
    from PIL import Image, ImageDraw
    far = pickle.loads((CACHE / 'far.pkl').read_bytes())
    fr, H, N = far_frame(), FAR_HALF, FAR_RASTER
    t0 = time.time()
    n = len(far['x'])
    pts = shapely.points(far['x'], far['z'])
    comp = [(g, nm, i) for g, k, nm, i in far['areas'] if k == 'complex']
    cidx = np.full(n, -1)
    if comp:
        a, b = shapely.STRtree([c[0] for c in comp]).query(pts, predicate='within')
        cidx[a] = b
    comm = [g for g, k, _, _ in far['areas'] if k == 'commercial']
    incomm = np.zeros(n, bool)
    if comm:
        incomm[shapely.STRtree(comm).query(pts, predicate='within')[0]] = True
    lat, lon = fr.latlon(far['x'], far['z'])
    hs, ks = np.zeros(n), np.zeros(n, np.uint8)
    for i, (b, ht, lv, nm, oid, hist) in enumerate(far['tags']):
        t = {'building': b or 'yes'}
        for key, val in (('height', ht), ('building:levels', lv), ('name', nm), ('historic', 'yes' if hist else None)):
            if val:
                t[key] = val
        ctx = {'cbd': in_cbd(lat[i], lon[i]), 'commercial': bool(incomm[i])}
        if cidx[i] >= 0:
            ctx['complex_floors'] = complex_floors(comp[cidx[i]][1], comp[cidx[i]][2])
        hs[i], ks[i] = building_style(t, far['area'][i], oid, ctx)
    print(f'far: heights for {n:,} buildings in {time.time() - t0:.0f}s', flush=True)

    # raster - R: lit floor area, G: major roads, B: water / forest / park
    px = 2 * H / N
    col, row = ((far['x'] + H) / px).astype(int), ((far['z'] + H) / px).astype(int)
    ok = (col >= 0) & (col < N) & (row >= 0) & (row < N)
    lit = np.where(ks == K_DIM, 0.3, 1.0) * far['area'] * np.maximum(1, hs / 3.0)
    fa = np.zeros((N, N))
    np.add.at(fa, (row[ok], col[ok]), lit[ok])
    red = (255 * (1 - np.exp(-blur(fa, 0.6) / 2500))).astype(np.uint8)
    to_px = lambda c: [((x + H) / px, (z + H) / px) for x, z in c]
    gimg = Image.new('L', (N, N), 0)
    gd = ImageDraw.Draw(gimg)
    for line, val in sorted(far['roads'], key=lambda r: r[1]):
        for ln in lines_of(line):
            gd.line(to_px(ln.coords), fill=val, width=2 if val >= 230 else 1)
    masks = {}
    for kind in ('park', 'forest', 'water'):
        img = Image.new('L', (N, N), 0)
        d = ImageDraw.Draw(img)
        for g, k, _, _ in far['areas']:
            if k != kind:
                continue
            for p in polys_of(g.simplify(px * 0.5)):
                if len(p.exterior.coords) > 2:
                    d.polygon(to_px(p.exterior.coords), fill=255)
                for r in p.interiors:
                    if len(r.coords) > 2:
                        d.polygon(to_px(r.coords), fill=0)
        masks[kind] = np.asarray(img) > 127
    blue = np.where(masks['water'], 255, np.where(masks['forest'], 150, np.where(masks['park'], 80, 0))).astype(np.uint8)
    (OUT / 'far').mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.dstack([red, np.asarray(gimg), blue])).save(OUT / 'far' / 'seoul-far.webp', 'WEBP',
                                                                         lossless=True, method=6)

    # DEM mountain ring (absolute metres ASL; venues subtract their elevation0)
    nd = FAR_DEM_N
    xs = np.linspace(-H, H, nd)
    Xg, Zg = np.meshgrid(xs, xs)
    dlat, dlon = fr.latlon(Xg.ravel(), Zg.ravel())
    hd = blur(dem_sampler(12)(dlat, dlon).reshape(nd, nd), 0.8)

    # tall buildings as instanced blocks (hero landmarks are drawn procedurally)
    sel = (hs >= FAR_MIN_H) & ok
    for h in HEROES.values():
        hx, hz = fr.xz(h['lat'], h['lon'])
        sel &= np.hypot(far['x'] - hx, far['z'] - hz) > 80
    idx = np.where(sel)[0]
    rot = np.round((np.mod(far['rot'][idx], math.pi) / math.pi) * 256) % 256
    data = {
        'format': 'aerolume-far', 'version': 1, 'center': {'lat': FAR_CENTER[0], 'lon': FAR_CENTER[1]}, 'half': H,
        'attribution': ATTRIBUTION, 'baked': time.strftime('%Y-%m-%d'),
        'raster': {'file': 'seoul-far.webp', 'n': N},
        'dem': {'n': nd, 'h': b64(np.round(hd), '<i2')},
        'buildings': {'count': int(len(idx)), 'unit': 2.0,
                      'x': b64(np.round(far['x'][idx] / 2), '<i2'), 'z': b64(np.round(far['z'][idx] / 2), '<i2'),
                      'w': b64(np.clip(np.round(far['w'][idx]), 4, 250), 'u1'),
                      'd': b64(np.clip(np.round(far['d'][idx]), 4, 250), 'u1'),
                      'rot': b64(rot, 'u1'), 'h': b64(np.clip(np.round(hs[idx] / 2), 1, 255), 'u1'),
                      'kind': b64(ks[idx], 'u1')},
    }
    p = OUT / 'far' / 'seoul-far.json'
    p.write_text(json.dumps(data, separators=(',', ':')), 'utf-8')
    print(f'far: {len(idx):,} blocks, json {p.stat().st_size / 1e6:.2f} MB, raster '
          f'{(OUT / "far" / "seoul-far.webp").stat().st_size / 1e6:.2f} MB in {time.time() - t0:.0f}s', flush=True)


# ---------------------------------------------------------------- airspace notes (reference only)
REF = {  # approximate reference points for distance notes
    'cheongwadae': (37.5866, 126.9748), 'yongsan': (37.5320, 126.9770),
    'gimpo': (37.5583, 126.7906), 'seoulab': (37.4453, 127.1139),
}
CTR_R = 9300.0


def airspace_notes(v, fr):
    def km(p):
        x, z = fr.xz(*p)
        return math.hypot(x, z) / 1000

    notes = [{
        'kind': 'P', 'label': 'P-73 비행금지구역 (참고용)',
        'note': (f'대통령 집무실 주변 비행금지구역. 2022년 용산 이전 때 용산 중심(반경 약 3.7 km)으로 재설정되었고, '
                 f'이후 집무실의 청와대 복귀 추진에 따라 다시 변경되었거나 변경 중일 수 있음. 이 장소는 청와대에서 약 '
                 f'{km(REF["cheongwadae"]):.1f} km, 용산 대통령실에서 약 {km(REF["yongsan"]):.1f} km 거리(직선, 근사). '
                 f'경계는 이 앱에 그리지 않으며, 참고용이므로 드론원스톱(drone.onestop.go.kr)에서 반드시 확인.')}]
    for key, label in (('gimpo', '김포공항 관제권(CTR)'), ('seoulab', '서울공항(성남) 관제권(CTR)')):
        d = km(REF[key])
        if d > 20:
            continue
        cx, cz = fr.xz(*REF[key])
        poly = [[round(cx + CTR_R * math.cos(a), 1), round(cz + CTR_R * math.sin(a), 1)]
                for a in np.linspace(0, 2 * math.pi, 49)[:-1]]
        inside = d * 1000 < CTR_R
        notes.append({'kind': 'CTR', 'label': f'{label} (참고용 근사 원)', 'polygon': poly,
                      'note': (f'비행장 기준점에서 약 {d:.1f} km — 반경 9.3 km 근사 원 기준 '
                               f'{"안쪽: 관제기관 승인 필요 가능성 높음" if inside else "바깥(근사)"}. '
                               f'실제 관제권 경계·승인 기관은 드론원스톱에서 확인.')})
    notes += [
        {'kind': 'note', 'label': '고도 150 m 규칙',
         'note': '지면·수면 기준 150 m 이상 비행은 비행승인 대상. 기본 쇼 박스 높이(150 m)는 상한 참고값이며 승인 범위에 맞춰 조정.'},
        {'kind': 'note', 'label': '야간 비행 / 군중 상공',
         'note': '일몰 후~일출 전 비행과 사람이 많은 곳 상공 비행은 특별비행승인(지방항공청) 대상. 관람 구역 상공 비행 금지를 기본으로 설계.'},
        {'kind': 'R', 'label': '서울 도심 비행제한 (참고)',
         'note': '서울 도심 상당 부분이 비행금지·제한구역(P-73, R-75 등)과 관제권에 걸쳐 있음. 비행승인·항공촬영 허가 필요 여부를 드론원스톱에서 확인.'},
        {'kind': 'note', 'label': '법적 고지',
         'note': '이 정보는 시뮬레이션용 참고 자료이며 비행 허가·법률 자문이 아님. 실제 비행 전 관계기관(국토교통부·지방항공청·수도방위사령부·관할 지자체) 승인 필수.'},
    ]
    if v['id'] in ('nodeul', 'yeouido', 'banpo'):
        notes.append({'kind': 'note', 'label': '한강공원 행사',
                      'note': '한강공원 내 이착륙·행사는 서울시(미래한강본부) 사용 허가 협의 필요 (참고).'})
    return notes


# ---------------------------------------------------------------- main
def find(raw_all, pattern):
    for vid, d in raw_all.items():
        if vid.startswith('hero:'):
            continue
        v = next(x for x in VENUES if x['id'] == vid)
        for g, t, i in d['areas'] + d['nodes']:
            if re.search(pattern, name_of(t)):
                c = g.centroid
                print(f'{vid:12s} {c.y:.5f},{c.x:.5f}  {t.get("name")}  '
                      f'{ {k: t[k] for k in t if k not in ("name", "name:en", "name:ko")} }')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', nargs='?', default='bake')
    ap.add_argument('pattern', nargs='?')
    ap.add_argument('--only')
    ap.add_argument('--refresh', action='store_true')
    a = ap.parse_args()
    pbf = ensure_pbf(a.refresh)
    raw_all = extract(pbf, a.refresh)
    if a.cmd == 'find':
        return find(raw_all, a.pattern)
    if a.cmd == 'far' or not a.only or not (OUT / 'far' / 'seoul-far.json').exists():
        bake_far()
        if a.cmd == 'far':
            return
    dem = dem_sampler()
    hero_raw = {k: raw_all['hero:' + k] for k in HEROES}
    OUT.mkdir(parents=True, exist_ok=True)
    idx_path = OUT / 'index.json'
    index = {x['id']: x for x in (json.loads(idx_path.read_text('utf-8')) if idx_path.exists() else [])}
    for v in VENUES:
        if a.only and v['id'] != a.only:
            continue
        t0 = time.time()
        venue, geo, stats = bake_venue(v, raw_all[v['id']], hero_raw, dem)
        p = OUT / venue['geometry']
        p.write_text(json.dumps(geo, ensure_ascii=False, separators=(',', ':')), 'utf-8')
        index[v['id']] = venue
        print(f'{v["id"]}: {p.stat().st_size / 1e6:.2f} MB in {time.time() - t0:.0f}s {stats}', flush=True)
    order = [v['id'] for v in VENUES]
    idx = [index[k] for k in order if k in index]
    idx_path.write_text(json.dumps(idx, ensure_ascii=False, indent=1), 'utf-8')
    # launch/show sites (showSites, bakedShowOrigin) are derived from the baked files: keep them in sync
    subprocess.run([sys.executable, str(HERE / 'sites.py'), str(OUT)], check=True)


if __name__ == '__main__':
    sys.exit(main())
