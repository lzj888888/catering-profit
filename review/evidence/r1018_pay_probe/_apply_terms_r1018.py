# -*- coding: utf-8 -*-
"""R1018 文案单源改造（按行尾原样落盘，双副本逐字节一致）"""
import io, os, sys

P = r"C:\Users\lzj\WorkBuddy\Claw\catering-profit\miniprogram\i18n\terms.js"
SPEC = r"C:\Users\lzj\WorkBuddy\Claw\catering-profit\specs\dev-specs\i18n\terms.js"
s = io.open(P, "r", encoding="utf-8", newline="").read()
orig = s

def rep(old, new, label):
    global s
    if s.count(old) != 1:
        raise SystemExit("替换目标不唯一或不存在: %s (count=%d)" % (label, s.count(old)))
    s = s.replace(old, new, 1)

# 1. 会员权益页：弱化免费版、强化开通会员
rep("      freeTitle: '免费版就能用',",
    "      freeTitle: '免费版也能用（点开看）',", "freeTitle")
rep("      paidTitle: '会员解锁（不再逐项收费）',",
    "      paidTitle: '开通会员，解锁这些（一次开通，不再逐项收费）',", "paidTitle")
rep("      payWaitBody: '微信已扣款成功，会员权益正在到账（通常几秒内）。可稍后下拉刷新，或到「我的 - 我的订单」查看。',",
    "      payWaitBody: '微信已扣款成功，会员权益正在到账（通常几秒内）。可稍后下拉刷新，或到「我的 - 我的订单」查看。',\r\n"
    "      // R1018：虚拟支付未就绪/拉起失败的明确反馈（不再误弹提审期「功能完善中」）\r\n"
    "      payUnavailableTitle: '支付暂不可用',\r\n"
    "      payUnavailableBody: '当前版本尚未接通支付通道，请用正式版打开，或稍后重试；也可联系客服。',\r\n"
    "      payUnavailableCancel: '联系客服',\r\n"
    "      payFailTitle: '支付未完成',\r\n"
    "      payFailBody: '支付没有完成，可稍后重试；若已扣款请到「我的订单」查看。',",
    "plansPage 支付失败文案")

# 2. 我的页会员条：不铺陈免费版能力，重点写开通会员与会员权益
rep("    memberFree: '免费版 · 能记账、看参考利润和盈亏平衡点',",
    "    memberFree: '免费版 · 开通会员，看清真实利润 ›',", "memberFree")
rep("    memberOpen: '去开通会员 ›',",
    "    memberOpen: '立即开通会员，解锁真实利润与同行基准 ›',", "memberOpen")
rep("    memberValueLine: '开通可多看：真实利润（扣摊销与库存倒轧）、同行基准、达标营业额与归因',",
    "    memberValueLine: '开通可多看：真实利润（扣装修设备分摊、按月底库存算真实消耗）、同行基准 5 项、达标营业额与归因、完整深度诊断与月报导出',",
    "memberValueLine")

# 3. 成本录入员：补删除能力与文案
rep("权限随时可暂停或收回。",
    "权限随时可暂停或收回，员工离职可直接删除。", "guideStep3")
rep("    revokeBtn: '收回',",
    "    revokeBtn: '收回',\r\n    deleteBtn: '删除',", "deleteBtn")
rep("    actionConfirm: '确认变更该成员状态？',",
    "    actionConfirm: '确认变更该成员状态？',\r\n"
    "    deleteConfirm: '删除后该员工立即失去录入权限，历史录入记录保留。确认删除？',",
    "deleteConfirm")

if s == orig:
    raise SystemExit("无改动")
io.open(P, "w", encoding="utf-8", newline="").write(s)
io.open(SPEC, "w", encoding="utf-8", newline="").write(s)
print("R1018 terms 双副本已更新，字节一致=%s" % (io.open(P, "rb").read() == io.open(SPEC, "rb").read()))
