# generates wireflow.html: Aerolume Studio v2 wireflow (real screens + flows + motion notes + design tokens)
import html, sys

out = sys.argv[1]
W, IH, HEAD, H, G = 640, 400, 60, 650, 220
X = [80 + i * (W + G) for i in range(4)]
Y = [440, 440 + H + 260, 440 + 2 * (H + 260)]
PW, PH = X[3] + W + 80, Y[2] + H + 120
cards = {
    'A': (0, 0, 'A', '온보딩 · 첫 실행', 'onboarding.jpg', [
        ('마운트', '점검 행 순차 표시 · 120 ms 간격'),
        ('왼쪽 기능 3줄', 'x −12→0 · spring gentle 260/30 · 80 ms 간격'),
        ('다음', '카드 교체: 나감 x −24, 200 ms launch / 들어옴 x 24→0, 400 ms glide'),
        ('모델 받기', '진행 막대 width 200 ms · 완료 시 lime → green')]),
    'B1': (1, 0, 'B1', '홈', 'home.jpg', [
        ('서울 드론쇼 데모', '데모 프로젝트 생성 → F, 카메라 비행 900 ms drift'),
        ('히어로', '태극 편대 Bloom 0.8 · 드론 밝기 호흡 2400 ms'),
        ('카드·버튼 hover', 'y −1 px · 테두리 강조 140 ms standard'),
        ('템플릿', '새 프로젝트 + 편대 즉시 생성 → D')]),
    'C': (2, 0, 'C', '생성 · 이미지·영상·SVG 가져오기', 'create.jpg', [
        ('파일 드래그', '드롭 영역 실선 lime, scale 1.015 · 200 ms'),
        ('분석 중', '스캔 라인 top 0→100 % · 1200 ms linear 반복'),
        ('결과 보기 전환', '원본 / 마스크 / 깊이 / 선 crossfade 200 ms'),
        ('편대 만들기 ⌘↵', '포인트가 슬롯으로 모임(Particle Assemble) 900 ms lume')]),
    'D': (3, 0, 'D', '편대', 'formation.jpg', [
        ('드론 수·모드·간격', '새 슬롯으로 재배치 900 ms lume · 드론당 0.6 ms 지연(최대 300)'),
        ('모드 세그먼트', '표시자 이동 spring snappy 520/38'),
        ('장면 목록 드래그', '순서 변경 spring gentle'),
        ('계산', '편대·경로는 Web Worker에서 (UI 비차단)')]),
    'E': (0, 1, 'E', '안무 타임라인', 'timeline.jpg', [
        ('재생 헤드 스크럽', 'spring scrub 900/60 · 놓으면 관성 · 키프레임 ±8 px 스냅'),
        ('안전 표시 클릭', '해당 시각으로 400 ms lume 이동 + 문제 드론 쌍 강조'),
        ('Space', '재생 / 정지 · 아이콘 모핑 200 ms'),
        ('전환 재생', '드론 트레일 0.6 s 잔상')]),
    'F': (1, 1, 'F', '시뮬레이션 · 서울 노들섬, 2곳 동시', 'simulate.jpg', [
        ('장소 선택', '7개 명소 · 카메라 비행 900 ms drift'),
        ('이륙·쇼 지점', '여러 곳 동시 선택 · 지점별 편대가 관람 시점 쪽으로 회전'),
        ('관람객 시점 1–5', '카메라 위치·목표 tween 900 ms drift'),
        ('바람', '위치 유지 오차·유효 최소 이격 실시간 표시')]),
    'G': (2, 1, 'G', '안전 검사', 'safety.jpg', [
        ('마운트', 'KPI 카드 y 8→0 · 40 ms 간격 · 280 ms glide'),
        ('판정 배너', '통과 / 경고 / 실패 crossfade 400 ms'),
        ('위반 클릭', 'E의 해당 시각 · "3D에서 보기" → F'),
        ('공역 지도', '모든 쇼 지점 + 금지·관제구역(참고용)')]),
    'H': (3, 1, 'H', '내보내기', 'export.jpg', [
        ('대상 카드', '체크 spring snappy'),
        ('체크리스트', '미확인 항목이 있으면 버튼이 "확인 후 내보내기"'),
        ('내보내기 ⌘E', '버튼 → 진행 행 모핑 280 ms glide · 완료 토스트 spring gentle'),
        ('결과', '지점별 ENU CSV · sites.json · show.json · 안전 리포트')]),
    'I': (0, 2, 'I', '설정 · 하드웨어·작업 공간·팀 서버', 'settings.jpg', [
        ('작업 공간', '로컬 / 공유 폴더 / 팀 서버(viewer·editor·admin)'),
        ('저장 충돌 409', '토스트 알림 · 버전 기록 20개 보관'),
        ('모션 줄이기', '변형 애니메이션 → 120 ms 페이드')]),
    'J': (1, 2, 'J', '명령 팔레트 ⌘K', 'palette.jpg', [
        ('⌘K', '스크림 140 ms · 패널 scale .98→1, y −8→0 · 200 ms glide'),
        ('↑ ↓', '하이라이트 이동 spring snappy'),
        ('Esc', 'scale .98 · opacity 0 · 140 ms launch')]),
    'S': (2, 2, 'S', 'GPU 없는 PC · 3D 대체 안내', 'nogpu.png', [
        ('WebGL 생성 실패', '그 화면만 안내 카드로 대체 (ErrorBoundary)'),
        ('나머지 화면', '편대·안전 검사·내보내기는 그대로 사용'),
        ('검증', 'macOS Intel CI 가상 머신에서 확인')]),
}


def box(k):
    c, r = cards[k][0], cards[k][1]
    return X[c], Y[r]


LIME, GREY = '#dafa9c', '#8f8f8f'
paths = []  # (d, dashed, colour, label, lx, ly)


def mid_r(k, dy=0):
    x, y = box(k)
    return x + W, y + HEAD + IH / 2 + dy


def mid_l(k, dy=0):
    x, y = box(k)
    return x, y + HEAD + IH / 2 + dy


for a, b, lab in [('A', 'B1', '시작하기'), ('B1', 'C', '새 프로젝트'), ('C', 'D', '편대 만들기 ⌘↵'),
                  ('E', 'F', '시뮬레이션'), ('F', 'G', '안전 검사'), ('G', 'H', '내보내기 ⌘E')]:
    (x1, y1), (x2, y2) = mid_r(a, -40), mid_l(b, -40)
    paths.append((f'M{x1 + 8},{y1} L{x2 - 12},{y2}', False, LIME, lab, (x1 + x2) / 2, y1 - 40))
# D -> E wraps to the next row
dx, dy = box('D')
ex, ey = box('E')
yb = dy + H + 70
paths.append((f'M{dx + W / 2},{dy + H + 6} L{dx + W / 2},{yb} L{ex + W / 2},{yb} L{ex + W / 2},{ey - 12}',
              False, LIME, '안무로', dx - 120, yb - 40))
# demo shortcut B1 -> F (same column)
bx, by = box('B1')
fx, fy = box('F')
paths.append((f'M{bx + W - 90},{by + H + 6} L{fx + W - 90},{fy - 12}', True, LIME, '서울 드론쇼 데모 (바로 F)', bx + W - 90, by + H + 150))
# G -> F "3D에서 보기", G -> E violation click
(x1, y1), (x2, y2) = mid_l('G', 60), mid_r('F', 60)
paths.append((f'M{x1 - 8},{y1} L{x2 + 12},{y2}', True, GREY, '3D에서 보기', (x1 + x2) / 2, y1 + 14))
gx, gy = box('G')
yb2 = gy + H + 80
paths.append((f'M{gx + W / 2},{gy + H + 6} L{gx + W / 2},{yb2} L{ex + W / 2 - 120},{yb2} L{ex + W / 2 - 120},{ey + H + 12}',
              True, GREY, '위반 클릭 → 그 시각의 타임라인', (gx + ex + W) / 2 - 120, yb2 + 14))
# entry arrows into row 3
for k, lab in [('I', '⌘, · 레일의 설정'), ('J', '어느 화면에서나 ⌘K'), ('S', 'WebGL을 만들 수 없을 때')]:
    x, y = box(k)
    paths.append((f'M{x + W / 2 + 160},{y - 100} L{x + W / 2 + 160},{y - 12}', True, GREY, lab, x + W / 2 + 160, y - 136))

e = html.escape


def card(k):
    c, r, cid, title, img, notes = cards[k]
    x, y = X[c], Y[r]
    rows = ''.join(f'<div class="n"><span class="t">{e(t)}</span><span class="d">{e(d)}</span></div>' for t, d in notes)
    return (f'<div class="card" style="left:{x}px;top:{y}px;width:{W}px;height:{H}px">'
            f'<div class="ch"><span class="id">{cid}</span><span class="ti">{e(title)}</span></div>'
            f'<img src="img/{img}" width="{W}" height="{IH}" alt="">'
            f'<div class="notes">{rows}</div></div>')


svg = [f'<svg class="flow" width="{PW}" height="{PH}" viewBox="0 0 {PW} {PH}">',
       f'<defs><marker id="al" markerWidth="10" markerHeight="10" refX="6" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="{LIME}"/></marker>'
       f'<marker id="ag" markerWidth="10" markerHeight="10" refX="6" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="{GREY}"/></marker></defs>']
labels = []
for d, dashed, col, lab, lx, ly in paths:
    dash = 'stroke-dasharray="10 8"' if dashed else ''
    mk = 'al' if col == LIME else 'ag'
    svg.append(f'<path d="{d}" fill="none" stroke="{col}" stroke-width="3" {dash} marker-end="url(#{mk})"/>')
    labels.append(f'<div class="lab{" dash" if dashed else ""}" style="left:{lx}px;top:{ly}px">{e(lab)}</div>')
svg.append('</svg>')
sw = [('#0a0a0a', 'ink-950 · 3D 뷰포트'), ('#0f0f0f', 'ink-900 · 앱 바탕'), ('#1a1a1a', 'ink-800 · 패널'),
      ('#2e2e2e', 'ink-600 · 선'), ('#8f8f8f', 'ink-200 · 보조 글자'), ('#ececec', 'ink-50 · 본문 글자'),
      ('#dafa9c', 'accent · pale lime'), ('#3de0a0', 'safe'), ('#ffb547', 'warn'), ('#ff5d73', 'danger')]
swh = ''.join(f'<div class="sw"><i style="background:{c}"></i><b>{c}</b><span>{e(n)}</span></div>' for c, n in sw)
mot = [('spring snappy', '520 / 38 / 1', '토글, 세그먼트, 칩'), ('spring gentle', '260 / 30 / 1', '패널, 팝오버, 토스트'),
       ('spring bouncy', '420 / 20 / 1', '완료 체크, 키프레임 드롭'), ('spring scrub', '900 / 60 / 0.6', '재생 헤드, 슬라이더'),
       ('glide', 'cubic-bezier(.05,.7,.1,1)', '들어옴 140–400 ms'), ('launch', 'cubic-bezier(.3,0,.8,.15)', '나감 200 ms'),
       ('lume', 'cubic-bezier(.16,1,.3,1)', '숫자, 정착 280–900 ms'), ('drift', 'cubic-bezier(.65,0,.35,1)', '카메라 400–900 ms'),
       ('standard', 'cubic-bezier(.2,0,0,1)', '기본 80–140 ms')]
moth = ''.join(f'<div class="m"><b>{e(a)}</b><code>{e(b)}</code><span>{e(c)}</span></div>' for a, b, c in mot)

css = f'''
*{{box-sizing:border-box;margin:0}}
body{{width:{PW}px;height:{PH}px;background:#0a0a0a;color:#ececec;font-family:'Noto Sans KR',sans-serif;position:relative;overflow:hidden}}
.hd{{position:absolute;left:80px;top:72px;width:{PW - 160}px;display:flex;gap:64px;align-items:flex-start}}
.hd h1{{font-size:44px;font-weight:700;letter-spacing:-.02em}}
.hd p{{margin-top:12px;font-size:18px;color:#8f8f8f;line-height:1.6;width:760px}}
.lg{{margin-top:22px;display:flex;gap:28px;font-size:15px;color:#b5b5b5;align-items:center}}
.lg i{{display:inline-block;width:44px;height:0;border-top:3px solid #dafa9c;margin-right:10px;vertical-align:middle}}
.lg i.d{{border-top:3px dashed #8f8f8f}}
.blk h2{{font-size:14px;font-weight:500;color:#8f8f8f;letter-spacing:.04em;margin-bottom:14px}}
.sws{{display:grid;grid-template-columns:repeat(2,250px);gap:8px 20px}}
.sw{{display:flex;align-items:center;gap:10px;font-size:13px}}
.sw i{{width:28px;height:28px;border-radius:4px;border:1px solid #2e2e2e;flex:none}}
.sw b{{font-family:'DM Mono',monospace;font-weight:400;width:70px}}
.sw span{{color:#8f8f8f}}
.ms{{display:flex;flex-direction:column;gap:7px}}
.m{{display:flex;gap:14px;font-size:13px;align-items:baseline}}
.m b{{width:120px;font-weight:500}}
.m code{{font-family:'DM Mono',monospace;color:#dafa9c;width:230px}}
.m span{{color:#8f8f8f}}
.ty{{font-size:13px;color:#b5b5b5;line-height:1.9}}
.ty b{{color:#ececec;font-weight:500}}
.card{{position:absolute;background:#141414;border:1px solid #2e2e2e;border-radius:8px;overflow:hidden}}
.ch{{height:{HEAD}px;display:flex;align-items:center;gap:12px;padding:0 18px;border-bottom:1px solid #262626}}
.id{{font-family:'DM Mono',monospace;font-size:14px;color:#0f0f0f;background:#dafa9c;border-radius:4px;padding:3px 8px}}
.ti{{font-size:19px;font-weight:500}}
.card img{{display:block;width:{W}px;height:{IH}px;object-fit:cover;border-bottom:1px solid #262626}}
.notes{{padding:16px 18px;display:flex;flex-direction:column;gap:11px}}
.n{{display:flex;gap:12px;font-size:14px;line-height:1.45}}
.n .t{{flex:none;width:150px;color:#ececec;font-weight:500}}
.n .d{{color:#8f8f8f}}
.flow{{position:absolute;left:0;top:0;pointer-events:none}}
.lab{{position:absolute;transform:translateX(-50%);background:#0a0a0a;color:#dafa9c;font-size:15px;font-weight:500;padding:2px 10px;white-space:nowrap}}
.lab.dash{{color:#b5b5b5}}
.ft{{position:absolute;left:80px;top:{PH - 70}px;font-size:13px;color:#6b6b6b}}
'''

page = f'''<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>Aerolume Studio — Wireflow v2</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&family=DM+Mono:wght@400;500&display=block" rel="stylesheet">
<script src="https://mcp.figma.com/mcp/html-to-design/capture.js" async></script>
<style>{css}</style></head><body>
<div class="hd">
 <div><h1>Aerolume Studio — 와이어플로우 v2</h1>
  <p>실제 앱 화면(v2.0.0) 기준. 화면 사이의 실선은 기본 흐름, 점선은 바로가기·예외 흐름. 각 화면 아래는 트리거와 그때 움직이는 대상·시간·이징입니다. 모든 애니메이션은 "모션 줄이기"에서 120 ms 페이드로 바뀝니다.</p>
  <div class="lg"><span><i></i>기본 흐름</span><span><i class="d"></i>바로가기 · 예외</span></div></div>
 <div class="blk"><h2>색 · v2 (soot / pale lime)</h2><div class="sws">{swh}</div></div>
 <div class="blk"><h2>모션 토큰 (stiffness / damping / mass · easing)</h2><div class="ms">{moth}</div></div>
 <div class="blk"><h2>서체 · 모양</h2><div class="ty"><b>Pretendard</b> 본문·UI<br><b>DM Mono</b> 숫자·좌표·시간<br><b>Instrument Sans</b> 워드마크만<br>radius 2 / 4 / 6 / 8<br>글로우·글래스·그라디언트 없음</div></div>
</div>
{''.join(svg)}
{''.join(card(k) for k in cards)}
{''.join(labels)}
<div class="ft">Aerolume Studio 2.0.0 · 화면: Windows 웹 빌드, macOS CI 실행 캡처 · 서울 지도 © OpenStreetMap contributors · 지형 SRTM</div>
</body></html>'''
open(out, 'w', encoding='utf8').write(page)
print(PW, PH)
