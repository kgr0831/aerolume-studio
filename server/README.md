# Aerolume 팀 서버 (SaaS 백엔드)

Aerolume Studio 데스크톱 앱이 연결하는 자체 호스팅 서버입니다. 의존성 없이 Node.js 20+ 하나로 실행됩니다.

```bash
# 1) 팀원 계정 발급 (토큰은 한 번만 표시 — 서버에는 SHA-256 해시만 저장)
node aerolume-server.mjs add-user "홍길동" admin
node aerolume-server.mjs add-user "현장 엔지니어" editor
node aerolume-server.mjs add-user "고객사 검수" viewer

# 2) 실행 (데이터: $AEROLUME_DATA, 기본 ./data)
node aerolume-server.mjs serve 8787
```

앱: 설정 › 계정 & 팀 › **팀 서버 연결**에 주소와 토큰을 넣습니다.

| 역할 | 열람 | 저장 | 삭제 |
| --- | --- | --- | --- |
| viewer | ✓ | | |
| editor | ✓ | ✓ | |
| admin | ✓ | ✓ | ✓ |

- **동시 저장 보호**: 앱은 자신이 연 버전(`baseUpdatedAt`)을 함께 보냅니다. 그 사이 다른 팀원이 저장했다면 409로 거부하고 앱이 "다른 팀원이 먼저 저장했습니다"를 표시합니다(덮어쓰기 없음).
- **버전 기록**: 저장마다 직전 버전을 `history/<id>/`에 보관(최근 50개), 앱의 버전 기록에서 복원.
- **보안**: 모든 요청에 Bearer 토큰 필요, 프로젝트 ID 경로 검증, 요청 크기 64 MB 제한, 원자적 쓰기. 인터넷에 노출할 때는 HTTPS 리버스 프록시(Caddy/Nginx) 뒤에 두세요.
- 테스트: `cd ../app && npx vitest run tests/server`.
