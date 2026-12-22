#!/usr/bin/env bash
#
# prepare-env.sh
# 서버의 공용 시크릿 파일(.env.production)에서 이 프로젝트(GWON)에 필요한 값만
# 골라 docker compose 가 읽는 .env 파일을 생성합니다.
#
# 사용법:
#   chmod +x scripts/prepare-env.sh
#   ./scripts/prepare-env.sh ../.env.production
#
set -euo pipefail

SRC="${1:-../.env.production}"
OUT=".env"

if [[ ! -f "$SRC" ]]; then
  echo "[prepare-env] 시크릿 파일을 찾을 수 없습니다: $SRC" >&2
  exit 1
fi

# 파일에서 KEY=VALUE 형태의 값을 읽는다 (값에 '='가 들어 있어도 안전)
# Windows CRLF, 앞뒤 공백, 따옴표 감싸기를 제거한다.
read_val() {
  local key="$1" file="$2" raw=""
  [[ -f "$file" ]] || return 0
  raw="$(grep -E "^[[:space:]]*${key}=" "$file" | head -n1 | sed -E "s/^[[:space:]]*${key}=//" || true)"
  # 'export KEY=값', 'KEY = 값' 처럼 적힌 줄도 받아 준다 (위에서 못 찾았을 때만)
  if [[ -z "$raw" ]]; then
    raw="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${key}[[:space:]]*=" "$file" | head -n1 | sed -E "s/^[^=]*=//" || true)"
  fi
  raw="${raw%$'\r'}"
  raw="${raw#"${raw%%[![:space:]]*}"}"
  raw="${raw%"${raw##*[![:space:]]}"}"
  if [[ "$raw" == \"*\" && "$raw" == *\" ]]; then
    raw="${raw:1:${#raw}-2}"
  elif [[ "$raw" == \'*\' && "$raw" == *\' ]]; then
    raw="${raw:1:${#raw}-2}"
  fi
  printf '%s' "$raw"
}

# ── 1) 운영 시크릿(.env.production)에서 주입 ───────────────────────────
GOOGLE_CLIENT_ID="$(read_val GOOGLE_CLIENT_ID_GWON "$SRC")"
DB_ROOT_PASSWORD="$(read_val DB_PASSWORD "$SRC")"
JWT_SECRET="$(read_val JWT_SECRET "$SRC")"
# 관리자(ADMIN)로 자동 승격할 이메일 목록 (쉼표 구분). 예: ADMIN_EMAILS_GWON=me@gmail.com
ADMIN_EMAILS="$(read_val ADMIN_EMAILS_GWON "$SRC")"
[[ -z "$ADMIN_EMAILS" ]] && ADMIN_EMAILS="$(read_val ADMIN_EMAILS "$SRC")"
# SUPER_ADMIN 으로 승격할 이메일 목록 (쉼표 구분). 이름 기반 승격은 하지 않는다.
SUPER_ADMIN_EMAILS="$(read_val SUPER_ADMIN_EMAILS_GWON "$SRC")"
[[ -z "$SUPER_ADMIN_EMAILS" ]] && SUPER_ADMIN_EMAILS="$(read_val SUPER_ADMIN_EMAILS "$SRC")"

# Google Drive 미니 금고 (서버 전용). 없으면 Drive 연동만 비활성. 값은 비어 있어도 된다.
GOOGLE_DRIVE_CLIENT_ID="$(read_val GOOGLE_DRIVE_CLIENT_ID "$SRC")"
[[ -z "$GOOGLE_DRIVE_CLIENT_ID" ]] && GOOGLE_DRIVE_CLIENT_ID="$(read_val GOOGLE_DRIVE_CLIENT_ID_GWON "$SRC")"
GOOGLE_DRIVE_CLIENT_SECRET="$(read_val GOOGLE_DRIVE_CLIENT_SECRET "$SRC")"
[[ -z "$GOOGLE_DRIVE_CLIENT_SECRET" ]] && GOOGLE_DRIVE_CLIENT_SECRET="$(read_val GOOGLE_DRIVE_CLIENT_SECRET_GWON "$SRC")"
GOOGLE_DRIVE_REFRESH_TOKEN="$(read_val GOOGLE_DRIVE_REFRESH_TOKEN "$SRC")"
[[ -z "$GOOGLE_DRIVE_REFRESH_TOKEN" ]] && GOOGLE_DRIVE_REFRESH_TOKEN="$(read_val GOOGLE_DRIVE_REFRESH_TOKEN_GWON "$SRC")"
GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON="$(read_val GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON "$SRC")"
[[ -z "$GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON" ]] && GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON="$(read_val GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_GWON "$SRC")"
GOOGLE_DRIVE_ROOT_FOLDER_ID="$(read_val GOOGLE_DRIVE_ROOT_FOLDER_ID "$SRC")"
[[ -z "$GOOGLE_DRIVE_ROOT_FOLDER_ID" ]] && GOOGLE_DRIVE_ROOT_FOLDER_ID="$(read_val GOOGLE_DRIVE_ROOT_FOLDER_ID_GWON "$SRC")"

GEMINI_API_KEY="$(read_val GWON_GEMINI_API_KEY "$SRC")"

# Claude (/halmal 전용). CLAUDE_WORKSPACE_ID 는 키가 특정 워크스페이스에 묶이지 않은 경우에만 필요하다.
CLAUDE_API_KEY="$(read_val CLAUDE_API_KEY "$SRC")"
CLAUDE_WORKSPACE_ID="$(read_val CLAUDE_WORKSPACE_ID "$SRC")"
HALMAL_DAILY_CAP="$(read_val HALMAL_DAILY_CAP "$SRC")"

# 바이낸스 (SUPER_ADMIN 전용 /BINANCE 대시보드) — 출금 권한 없는 조회/거래용 키
BINANCE_API_KEY="$(read_val BINANCE_API_KEY "$SRC")"
[[ -z "$BINANCE_API_KEY" ]] && BINANCE_API_KEY="$(read_val GWON_BINANCE_API_KEY "$SRC")"
BINANCE_SECRET_KEY="$(read_val BINANCE_SECRET_KEY "$SRC")"
[[ -z "$BINANCE_SECRET_KEY" ]] && BINANCE_SECRET_KEY="$(read_val BINANCE_API_SECRET "$SRC")"
[[ -z "$BINANCE_SECRET_KEY" ]] && BINANCE_SECRET_KEY="$(read_val GWON_BINANCE_SECRET_KEY "$SRC")"

CLOUDFLARE_TUNNEL_TOKEN="$(read_val CLOUDFLARE_TUNNEL_TOKEN "$SRC")"

# 캘린더 디스코드 웹훅. #일정-오늘 / #일정-일주일. 없으면 9시 알림·종 버튼이 전송되지 않는다.
GWON_SCHEDULE_TODAY="$(read_val GWON_SCHEDULE_TODAY "$SRC")"
[[ -z "$GWON_SCHEDULE_TODAY" ]] && GWON_SCHEDULE_TODAY="$(read_val gwon_schedule_today "$SRC")"
[[ -z "$GWON_SCHEDULE_TODAY" ]] && GWON_SCHEDULE_TODAY="$(read_val DISCORD_SCHEDULE_TODAY "$SRC")"
GWON_SCHEDULE_WEEK="$(read_val GWON_SCHEDULE_WEEK "$SRC")"
[[ -z "$GWON_SCHEDULE_WEEK" ]] && GWON_SCHEDULE_WEEK="$(read_val gwon_schedule_week "$SRC")"
[[ -z "$GWON_SCHEDULE_WEEK" ]] && GWON_SCHEDULE_WEEK="$(read_val DISCORD_SCHEDULE_WEEK "$SRC")"
[[ -z "$CLOUDFLARE_TUNNEL_TOKEN" ]] && CLOUDFLARE_TUNNEL_TOKEN="$(read_val CLOUDFLARE_TUNNEL_TOKEN "$OUT")"
[[ -z "${DB_ROOT_PASSWORD}" ]] && DB_ROOT_PASSWORD="$(read_val DB_ROOT_PASSWORD "$OUT")"

# JWT_SECRET 이 없으면 생성하고, 다음 배포에도 유지되도록 시크릿 파일에 보관
if [[ -z "$JWT_SECRET" ]]; then
  JWT_SECRET="$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  echo "JWT_SECRET=${JWT_SECRET}" >> "$SRC"
  echo "[prepare-env] JWT_SECRET 을 새로 생성해 ${SRC} 에 저장했습니다."
fi

# ── 3) 필수값 검증 ───────────────────────────────────────────────────
if [[ -z "$GOOGLE_CLIENT_ID" ]]; then
  echo "[prepare-env] 경고: ${SRC} 에서 GOOGLE_CLIENT_ID_GWON 을 찾지 못했습니다. 구글 로그인이 동작하지 않습니다." >&2
fi
if [[ -z "$DB_ROOT_PASSWORD" ]]; then
  echo "[prepare-env] 오류: DB_PASSWORD(또는 DB_ROOT_PASSWORD) 를 찾지 못했습니다." >&2
  exit 1
fi
if [[ -z "$CLOUDFLARE_TUNNEL_TOKEN" ]]; then
  echo "[prepare-env] 경고: CLOUDFLARE_TUNNEL_TOKEN 이 비어 있습니다." >&2
fi
if [[ -z "$GEMINI_API_KEY" ]]; then
  echo "[prepare-env] 경고: GWON_GEMINI_API_KEY 를 찾지 못했습니다. AI 챗봇이 동작하지 않습니다." >&2
fi
if [[ -z "$CLAUDE_API_KEY" ]]; then
  echo "[prepare-env] 경고: CLAUDE_API_KEY 를 찾지 못했습니다. /halmal 이 '준비 중'으로 표시됩니다." >&2
fi
if [[ -z "$BINANCE_API_KEY" || -z "$BINANCE_SECRET_KEY" ]]; then
  echo "[prepare-env] 경고: BINANCE_API_KEY / BINANCE_SECRET_KEY 를 찾지 못했습니다. /BINANCE 대시보드의 잔고·포지션 조회가 비활성화됩니다. (공개 스캐너는 정상 동작)" >&2
fi
if [[ -z "$GWON_SCHEDULE_TODAY" && -z "$GWON_SCHEDULE_WEEK" ]]; then
  echo "[prepare-env] 경고: GWON_SCHEDULE_TODAY / GWON_SCHEDULE_WEEK 를 찾지 못했습니다. 캘린더 디스코드 알림이 동작하지 않습니다." >&2
fi
if [[ -z "$GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON" && ( -z "$GOOGLE_DRIVE_CLIENT_ID" || -z "$GOOGLE_DRIVE_CLIENT_SECRET" || -z "$GOOGLE_DRIVE_REFRESH_TOKEN" ) ]]; then
  echo "[prepare-env] 경고: Drive 자격 증명이 없습니다. GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON 또는 GOOGLE_DRIVE_CLIENT_ID/SECRET/REFRESH_TOKEN 을 설정하세요. Drive 미니 금고만 비활성." >&2
fi
if [[ -z "$GOOGLE_DRIVE_ROOT_FOLDER_ID" ]]; then
  echo "[prepare-env] 경고: GOOGLE_DRIVE_ROOT_FOLDER_ID 가 비어 있습니다. Drive 금고 폴더 목록은 루트 연결 전까지 열리지 않습니다." >&2
fi
if [[ -z "$SUPER_ADMIN_EMAILS" ]]; then
  echo "[prepare-env] 경고: SUPER_ADMIN_EMAILS_GWON(또는 SUPER_ADMIN_EMAILS) 가 비어 있습니다. SUPER_ADMIN 자동 승격이 없습니다. (기존 DB 권한은 유지)" >&2
fi

# ── 4) .env 생성 ─────────────────────────────────────────────────────
cat > "$OUT" <<EOF
# 이 파일은 scripts/prepare-env.sh 가 자동 생성합니다. 직접 수정하지 마세요.
DB_ROOT_PASSWORD=${DB_ROOT_PASSWORD}
GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID}
JWT_SECRET=${JWT_SECRET}
ADMIN_EMAILS=${ADMIN_EMAILS}
SUPER_ADMIN_EMAILS=${SUPER_ADMIN_EMAILS}
GOOGLE_DRIVE_CLIENT_ID=${GOOGLE_DRIVE_CLIENT_ID}
GOOGLE_DRIVE_CLIENT_SECRET=${GOOGLE_DRIVE_CLIENT_SECRET}
GOOGLE_DRIVE_REFRESH_TOKEN=${GOOGLE_DRIVE_REFRESH_TOKEN}
GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON=${GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON}
GOOGLE_DRIVE_ROOT_FOLDER_ID=${GOOGLE_DRIVE_ROOT_FOLDER_ID}
GEMINI_API_KEY=${GEMINI_API_KEY}
CLAUDE_API_KEY=${CLAUDE_API_KEY}
CLAUDE_WORKSPACE_ID=${CLAUDE_WORKSPACE_ID}
HALMAL_DAILY_CAP=${HALMAL_DAILY_CAP}
BINANCE_API_KEY=${BINANCE_API_KEY}
BINANCE_SECRET_KEY=${BINANCE_SECRET_KEY}
CLOUDFLARE_TUNNEL_TOKEN=${CLOUDFLARE_TUNNEL_TOKEN}
GWON_SCHEDULE_TODAY=${GWON_SCHEDULE_TODAY}
GWON_SCHEDULE_WEEK=${GWON_SCHEDULE_WEEK}
EOF

# 시크릿 값이 터미널·로그에 남지 않도록 존재 여부와 길이만 출력한다.
mask() {
  local val="$1" empty_label="${2:-없음}"
  if [[ -z "$val" ]]; then
    echo "(${empty_label})"
  else
    echo "(설정됨, ${#val} chars)"
  fi
}

echo "[prepare-env] .env 생성 완료:"
echo "  - DB_ROOT_PASSWORD       : $(mask "$DB_ROOT_PASSWORD")"
echo "  - GOOGLE_CLIENT_ID       : $(mask "$GOOGLE_CLIENT_ID" "없음 — 구글 로그인 비활성")"
echo "  - JWT_SECRET             : $(mask "$JWT_SECRET")"
echo "  - ADMIN_EMAILS           : ${ADMIN_EMAILS:+(설정됨)}${ADMIN_EMAILS:+ }${ADMIN_EMAILS:-(없음 — 관리자 자동승격 비활성)}"
echo "  - SUPER_ADMIN_EMAILS     : $(mask "$SUPER_ADMIN_EMAILS" "없음 — SUPER_ADMIN 자동승격 비활성")"
echo "  - GOOGLE_DRIVE_CLIENT_ID           : $(mask "$GOOGLE_DRIVE_CLIENT_ID" "없음")"
echo "  - GOOGLE_DRIVE_CLIENT_SECRET       : $(mask "$GOOGLE_DRIVE_CLIENT_SECRET" "없음")"
echo "  - GOOGLE_DRIVE_REFRESH_TOKEN       : $(mask "$GOOGLE_DRIVE_REFRESH_TOKEN" "없음")"
echo "  - GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON: $(mask "$GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON" "없음 — 인라인 JSON 또는 경로")"
echo "  - GOOGLE_DRIVE_ROOT_FOLDER_ID      : $(mask "$GOOGLE_DRIVE_ROOT_FOLDER_ID" "없음 — 금고 루트 미지정")"
echo "  - GEMINI_API_KEY         : $(mask "$GEMINI_API_KEY" "없음 — 챗봇 비활성")"
echo "  - CLAUDE_API_KEY         : $(mask "$CLAUDE_API_KEY" "없음 — /halmal 비활성")"
echo "  - BINANCE_API_KEY        : $(mask "$BINANCE_API_KEY" "없음 — 잔고·포지션 비활성")"
echo "  - BINANCE_SECRET_KEY     : $(mask "$BINANCE_SECRET_KEY" "없음 — 잔고·포지션 비활성")"
echo "  - CLOUDFLARE_TUNNEL_TOKEN: $(mask "$CLOUDFLARE_TUNNEL_TOKEN" "없음 — 터널 비활성")"
echo "  - GWON_SCHEDULE_TODAY        : $(mask "$GWON_SCHEDULE_TODAY" "없음 — #일정-오늘 비활성")"
echo "  - GWON_SCHEDULE_WEEK         : $(mask "$GWON_SCHEDULE_WEEK" "없음 — #일정-일주일 비활성")"
