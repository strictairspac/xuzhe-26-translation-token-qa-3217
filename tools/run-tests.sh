#!/usr/bin/env bash
# 纯 Node 测试：把 core/domain 的 TS 编译到 dist-test，补全 ESM 扩展名后跑 node:test。
# 仅用于本地验证合并逻辑，不参与前端构建（前端由 Vite 处理无扩展名导入）。
set -euo pipefail
cd "$(dirname "$0")/.."

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cat > /tmp/tsconfig.test.json <<EOF
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ES2022",
    "moduleResolution": "Bundler",
    "outDir": "$ROOT/dist-test",
    "rootDir": "$ROOT/src",
    "strict": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "types": []
  },
  "include": ["$ROOT/src/core/**/*.ts", "$ROOT/src/domain/**/*.ts"]
}
EOF

rm -rf dist-test
npx tsc -p /tmp/tsconfig.test.json
find dist-test -name '*.js' | xargs sed -i "s|from '\(\.\./[^']*\)'|from '\1.js'|g; s|from '\(\./[^']*\)'|from '\1.js'|g"
sed -i "s|brief.json.js|brief.json|; s|import config from '../../brief.json';|import config from '../../brief.json' with { type: 'json' };|" dist-test/core/workspace.js
cp brief.json dist-test/brief.json

node --test tools/*.test.mjs
