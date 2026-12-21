#!/bin/sh
# img 폴더 아래 모든 png 목록으로 manifest.json 생성 (deploy 폴더에서 실행)
cd "$(dirname "$0")/img" || exit 1
find . -name '*.png' | LC_ALL=C sort | sed 's|^\./||; s/.*/"&"/' | paste -sd, | sed 's/^/[/;s/$/]/' > manifest.json
[ -s manifest.json ] || echo '[]' > manifest.json
cp manifest.json ../public/img/ 2>/dev/null; cat manifest.json
