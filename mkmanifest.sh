#!/bin/sh
# img 폴더 아래 모든 png·gif·mp4 목록으로 manifest.json 생성 (deploy 폴더에서 실행)
# 루트/퍼블릭 4곳(img, public/img, ., public)에 동일 복사
cd "$(dirname "$0")/img" || exit 1
find . -type f \( -name '*.png' -o -name '*.gif' -o -name '*.mp4' \) | LC_ALL=C sort | sed 's|^\./||; s/.*/"&"/' | paste -sd, | sed 's/^/[/;s/$/]/' > manifest.json
[ -s manifest.json ] || echo '[]' > manifest.json
cp manifest.json ../public/img/ 2>/dev/null; cp manifest.json .. 2>/dev/null; cp manifest.json ../public/ 2>/dev/null; cat manifest.json
