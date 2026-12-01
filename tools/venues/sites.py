"""Find several drone launch / show sites per venue from the baked geometry and write them into index.json.

A site needs room for the launch pad (300 drones at 3 m ≈ 75 × 40 m):
  - river/lake sites: launch barge on water with ≥ WATER_CLEAR m of water around it
  - land sites: park/plaza ground with no building within LAND_CLEAR m
Sites are spread out (≥ MIN_SPACING m apart), stay inside the baked radius, and face the nearest audience viewpoint.
The venue's existing showOrigin stays the first site.  usage: python tools/venues/sites.py [venues dir]
"""
import base64
import json
import math
import os
import struct
import sys
from collections import deque

DIR = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', '..', 'app', 'src', 'renderer', 'public', 'venues')
WATER_CLEAR, LAND_CLEAR, MIN_SPACING, MAX_SITES = 50.0, 60.0, 450.0, 4


def grid(b64, n):
    raw = base64.b64decode(b64)
    return [[raw[i * n + j] for j in range(n)] for i in range(n)]


def polys(f, key):
    p = f[key]
    xz = struct.unpack(f'<{len(base64.b64decode(p["xz"])) // 2}h', base64.b64decode(p['xz']))
    rings = struct.unpack(f'<{len(base64.b64decode(p["rings"])) // 4}I', base64.b64decode(p['rings']))
    q, out, k = f['q'], [], 0
    for cnt in rings:
        out.append([(xz[(k + i) * 2] * q, xz[(k + i) * 2 + 1] * q) for i in range(cnt)])
        k += cnt
    return out


def distance_field(blocked, n, cell):
    """BFS (8-neighbour, metres) distance from every cell to the nearest blocked cell"""
    INF = 1e9
    d = [[INF] * n for _ in range(n)]
    dq = deque()
    for i in range(n):
        for j in range(n):
            if blocked[i][j]:
                d[i][j] = 0
                dq.append((i, j))
    while dq:
        i, j = dq.popleft()
        for di, dj, w in ((1, 0, 1), (-1, 0, 1), (0, 1, 1), (0, -1, 1), (1, 1, 1.414), (1, -1, 1.414), (-1, 1, 1.414), (-1, -1, 1.414)):
            a, b = i + di, j + dj
            if 0 <= a < n and 0 <= b < n and d[a][b] > d[i][j] + w * cell:
                d[a][b] = d[i][j] + w * cell
                dq.append((a, b))
    return d


def osm_namer(venue):
    """names from the cached OSM extract (bake.py): containing water body + nearest named park/square"""
    import pickle
    from pathlib import Path
    sys.path.insert(0, os.path.dirname(__file__))
    import bake  # noqa: E402  (Frame projection, same as the baked geometry)
    from shapely.geometry import Point
    cache = Path(os.path.dirname(__file__)) / '.cache' / 'extract.pkl'
    if not cache.exists():
        return None
    data = pickle.loads(cache.read_bytes()).get(venue['id'])
    if not data:
        return None
    frame = bake.Frame(venue['lat'], venue['lon'])
    def nm(t):
        return t.get('name:ko') or t.get('name')
    waters = [(g, nm(t)) for g, t, _ in data['areas'] if nm(t) and (t.get('natural') == 'water' or t.get('waterway') == 'riverbank' or t.get('water'))]
    places = [(g, nm(t)) for g, t, _ in data['areas'] if nm(t) and (t.get('leisure') in ('park', 'garden', 'recreation_ground', 'common') or t.get('place') == 'square' or t.get('landuse') == 'recreation_ground' or (t.get('highway') == 'pedestrian' and t.get('area') == 'yes'))]
    heritage = [g for g, t, _ in data['areas'] if t.get('historic') or t.get('heritage') or (nm(t) or '') in ('경복궁', '창덕궁', '덕수궁', '청와대')]
    bridges = [(g, nm(t)) for g, t, _ in data['areas'] if nm(t) and t.get('man_made') == 'bridge' and nm(t).endswith('교')]

    def forbidden(x, z):
        lat, lon = frame.latlon(x, z)
        pt = Point(lon, lat)
        return any(g.contains(pt) for g in heritage)

    def bridge(x, z):
        lat, lon = frame.latlon(x, z)
        d, n = min(((g.distance(Point(lon, lat)) * 111_000, n) for g, n in bridges), default=(1e9, None))
        return n if d < 900 else None

    def name(x, z, kind):
        lat, lon = frame.latlon(x, z)
        pt = Point(lon, lat)
        deg = 1 / 111_000
        water = next((n for g, n in waters if g.contains(pt)), None) or ('한강' if kind == 'water' else None)
        near = min(((g.distance(pt) / deg, n) for g, n in places), default=(1e9, None))
        anchor = near[1] if near[0] < 700 and '사업' not in near[1] else None
        if kind == 'water':
            return f'{anchor} 앞 {water}' if anchor and anchor != water else water
        return anchor
    name.forbidden, name.bridge = forbidden, bridge
    return name


def short(name):
    return name.split(' (')[0].split('(')[0].strip()


def main():
    idx_path = os.path.join(DIR, 'index.json')
    idx = json.load(open(idx_path, encoding='utf8'))
    for v in idx:
        # idempotent: always start from the venue's original default (kept as bakedShowOrigin)
        v.setdefault('bakedShowOrigin', v['showOrigin'])
        v['showOrigin'] = v['bakedShowOrigin']
        v.pop('showSites', None)
    for v in idx:
        f = json.load(open(os.path.join(DIR, v['geometry']), encoding='utf8'))
        lc = f['landcover']
        n, size = lc['n'], lc['size']
        cell = size / n
        water = grid(lc['water'], n)
        green = grid(lc['green'], n)
        to_ij = lambda x, z: (int((z + size / 2) / cell), int((x + size / 2) / cell))
        to_xz = lambda i, j: ((j + 0.5) * cell - size / 2, (i + 0.5) * cell - size / 2)
        # building occupancy (bbox rasterisation is enough at ~8 m cells for a clearance test)
        bld = [[False] * n for _ in range(n)]
        for ring in polys(f, 'buildings'):
            xs, zs = [p[0] for p in ring], [p[1] for p in ring]
            i0, j0 = to_ij(min(xs), min(zs))
            i1, j1 = to_ij(max(xs), max(zs))
            for i in range(max(0, i0), min(n, i1 + 1)):
                for j in range(max(0, j0), min(n, j1 + 1)):
                    bld[i][j] = True
        is_water = [[water[i][j] > 127 for j in range(n)] for i in range(n)]
        water_clear = distance_field([[not is_water[i][j] for j in range(n)] for i in range(n)], n, cell)
        land_clear = distance_field([[bld[i][j] or is_water[i][j] for j in range(n)] for i in range(n)], n, cell)

        namer = osm_namer(v)
        bad = (lambda x, z: False) if not namer else namer.forbidden
        vps = v['viewpoints']
        cands = []
        lim = f['radius'] * 0.72
        for i in range(0, n, 3):
            for j in range(0, n, 3):
                x, z = to_xz(i, j)
                if math.hypot(x, z) > lim:
                    continue
                if is_water[i][j] and water_clear[i][j] >= WATER_CLEAR:
                    kind, clear = 'water', water_clear[i][j]
                elif not is_water[i][j] and land_clear[i][j] >= LAND_CLEAR and green[i][j] > 60:
                    kind, clear = 'park', land_clear[i][j]
                else:
                    continue
                dv = min(math.hypot(x - p['position'][0], z - p['position'][2]) for p in vps)
                if dv < 120 or dv > 1500:
                    continue  # too close to the crowd, or too far to be seen well
                if bad(x, z):
                    continue  # palaces / heritage grounds are not launch sites
                score = min(clear, 200) - 0.05 * abs(dv - 450)
                cands.append((score, x, z, kind))
        cands.sort(reverse=True)

        o = v['showOrigin']
        chosen = [] if bad(o[0], o[2]) else [(o[0], o[2], 'origin')]
        if not chosen:
            print(f'  {v["id"]}: default show origin lies on heritage ground -> replaced by the best candidate')
        for s, x, z, kind in cands:
            if len(chosen) >= MAX_SITES:
                break
            if all(math.hypot(x - cx, z - cz) >= MIN_SPACING for cx, cz, _ in chosen):
                chosen.append((x, z, kind))

        sites = []
        for k, (x, z, kind) in enumerate(chosen):
            near = min(vps, key=lambda p: math.hypot(x - p['position'][0], z - p['position'][2]))
            i, j = to_ij(x, z)
            k_ = kind if kind != 'origin' else ('water' if 0 <= i < n and 0 <= j < n and is_water[i][j] else 'park')
            label = {'water': '수상 바지선', 'park': '공원 이륙장'}[k_]
            name = (namer and namer(x, z, k_)) or f'{short(near["nameKo"])} 인근'
            if kind == 'origin':
                name += ' (기본)'
            sites.append({
                'id': f'{v["id"]}-s{k + 1}',
                'nameKo': f'{name} · {label}',
                'kind': k_,
                'origin': [round(x, 1), o[1] if kind == 'origin' else (0.0 if k_ == 'water' else round(o[1], 1)), round(z, 1)],
                'facing': near['id'],
                'clearance': round(min(water_clear[i][j] if k_ == 'water' else land_clear[i][j], 999), 1) if 0 <= i < n and 0 <= j < n else None
            })
        # disambiguate repeated names with the nearest bridge
        for st in sites:
            if sum(1 for t in sites if t['nameKo'] == st['nameKo']) > 1 and namer:
                b = namer.bridge(st['origin'][0], st['origin'][2])
                x, z = st['origin'][0], st['origin'][2]
                side = ('동측' if x > 0 else '서측') if abs(x) > abs(z) else ('남측' if z > 0 else '북측')  # z is south
                st['nameKo'] = st['nameKo'].replace(' · ', f' ({b + " 인근" if b else side}) · ', 1)
        if kind_of_first_dropped := (chosen and chosen[0][2] != 'origin'):
            # no usable default: start from the site closest to the venue centre (the main audience area)
            sites.sort(key=lambda st: math.hypot(st['origin'][0], st['origin'][2]))
        v['showSites'] = sites
        v['showOrigin'] = sites[0]['origin']  # the first site is the default frame for planning/rendering
        print(v['id'], [(s['nameKo'], s['origin'][0], s['origin'][2], s['clearance']) for s in sites])
    json.dump(idx, open(idx_path, 'w', encoding='utf8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
