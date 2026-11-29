#!/bin/sh
# R787 模拟器走查（已验证可用的最小链条）
#
# 三条硬前提，缺一条就"通道坏了"的假象：
#   1) 端口要等真的 OPEN（约 45~60s）再 connect —— 别 connect 完立刻 evaluate
#   2) 🔴 路由参数必须挡掉 Git Bash 的路径转换，否则 /subpkg/... 会被改写成
#      C:/Program Files/.../subpkg/... ⇒ reLaunch 静默失败、页面停在首页
#      ⇒ 用法：MSYS_NO_PATHCONV=1 或把路由写死在脚本里
#   3) 连接断开后页面会重置到首页 ⇒ "导航 + 读 data + 截图" 要在**同一连接**内做完
#
# 跑法：
#   MSYS_NO_PATHCONV=1 sh review/evidence/r787_probe/走查.sh /subpkg/biz/card/index out.png
set -e
ROUTE="${1:-/subpkg/biz/card/index}"
OUT="${2:-/tmp/shot.png}"
NODE_PATH="C:/Users/lzj/.workbuddy/binaries/node/mpauto/node_modules" \
ROUTE="$ROUTE" OUT="$OUT" \
node "$(dirname "$0")/nav_to.js"
