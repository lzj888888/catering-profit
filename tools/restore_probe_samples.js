#!/usr/bin/env node
// tools/restore_probe_samples.js —— `_probe_tmp/` 三个真实账单样本的**一键还原**（R899c）
//
// ===== 为什么要有它（2026-12-10 事故）=====
// R899 清理探针时 `rm -rf _probe_tmp/` 把整个目录删了。那里面除了本轮探针，还有**李老师的真实
// 销售账单样本**（.gitignore:93 明写「目录留在仓内，r249_recalc.py 硬引用路径，外移会断复现」）。
// 当时误判成「无法恢复」，实际 `review/evidence/` 里一直存着归档副本，只是文件名不同
// （jd_bill_20260930.xlsx / jd_sku_bill_20260930.xlsx）⇒ 是我找得不对，不是真的没有。
//
// ⇒ 本脚本把「去哪儿找 + 怎么校验」固化成命令，下次误删一条命令复原，不必再翻微信聊天记录。
//
// ===== 用法 =====
//   node tools/restore_probe_samples.js          还原并校验 MD5
//   node tools/restore_probe_samples.js --check   只校验现状，不写盘（可进门禁/巡检）
//
// ===== 边界（诚实声明）=====
// · 只还原这**三个**样本；`_probe_tmp/` 里的其它过程件（b3_export 等）不归本脚本管。
// · 样本含真实业务数据 ⇒ 只写本地 `_probe_tmp/`（已 gitignore），**绝不入库、不打印内容**。
// · 源文件缺失时**响亮失败**（退出码 1），不静默跳过（否则"以为还原了"是更坏的结果）。

'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DEST_DIR = path.join(ROOT, '_probe_tmp');

// 样本定义：dest = _probe_tmp 下的文件名；src = 归档副本（相对仓库根）；
//   md5 = 原件指纹（2026-12-10 实测值，与归档副本逐一核对一致）。
const SAMPLES = [
  {
    dest: 'taobao_goods.xlsx',
    kind: 'b64',
    src: 'review/evidence/r249_import/taobao_goods.b64',
    md5: 'ba724ef6d03dafd478bced4948c1cbe1',
    note: '淘宝闪购·商品下载（18 列 / 354 行）',
  },
  {
    dest: 'jd_order.xlsx',
    kind: 'copy',
    src: 'review/evidence/r242_jd_bill/jd_bill_20260930.xlsx',
    md5: '4ce42a3b62fb30b8719953515d7984d7',
    note: '京东秒送·订单对账单（82 列 / 117 行）',
  },
  {
    dest: 'jd_sku.xlsx',
    kind: 'copy',
    src: 'review/evidence/r242_jd_bill/jd_sku_bill_20260930.xlsx',
    md5: '4e9037fd8143d768629ef5b59927c5e5',
    note: '京东秒送·sku 对账单（空表：仅表头 27 列、零数据行，见 r242 README §六）',
  },
];

const CHECK_ONLY = process.argv.indexOf('--check') >= 0;

function md5Of(buf) {
  return crypto.createHash('md5').update(buf).digest('hex');
}

function readSource(s) {
  const p = path.join(ROOT, s.src);
  if (!fs.existsSync(p)) return { ok: false, why: '归档源不存在：' + s.src };
  const raw = fs.readFileSync(p);
  if (s.kind === 'b64') {
    // b64 文件可能带换行 ⇒ Buffer 的 base64 解码会忽略非法字符（含 \r\n），可直接解
    const buf = Buffer.from(raw.toString('utf8'), 'base64');
    if (!buf.length) return { ok: false, why: 'b64 解码为空：' + s.src };
    return { ok: true, buf };
  }
  return { ok: true, buf: raw };
}

function main() {
  console.log('===== _probe_tmp 样本还原（' + (CHECK_ONLY ? '仅校验' : '还原并校验') + '）=====');
  if (!CHECK_ONLY && !fs.existsSync(DEST_DIR)) fs.mkdirSync(DEST_DIR, { recursive: true });

  let bad = 0, good = 0;
  for (const s of SAMPLES) {
    const destPath = path.join(DEST_DIR, s.dest);

    // —— 现状已一致 ⇒ 什么都不做（幂等）
    if (fs.existsSync(destPath)) {
      const cur = md5Of(fs.readFileSync(destPath));
      if (cur === s.md5) {
        good++;
        console.log(`  ✅ ${s.dest} 已就位（md5 匹配）—— ${s.note}`);
        continue;
      }
      console.log(`  ⚠️  ${s.dest} 存在但 md5 不符（现状 ${cur.slice(0, 8)}…）⇒ ${CHECK_ONLY ? '需还原' : '将覆盖'}`);
    } else {
      console.log(`  ⚠️  ${s.dest} 缺失 ⇒ ${CHECK_ONLY ? '需还原' : '将写入'}`);
    }

    if (CHECK_ONLY) { bad++; continue; }

    const got = readSource(s);
    if (!got.ok) {
      bad++;
      console.log(`  ❌ ${s.dest} 还原失败 —— ${got.why}`);
      continue;
    }
    const gotMd5 = md5Of(got.buf);
    if (gotMd5 !== s.md5) {
      // 源在但内容对不上 ⇒ 不能写（写了就是"以为还原了，其实换了另一份数据"）
      bad++;
      console.log(`  ❌ ${s.dest} 源 md5 不符（源 ${gotMd5.slice(0, 8)}… ≠ 期望 ${s.md5.slice(0, 8)}…）⇒ 拒写`);
      continue;
    }
    fs.writeFileSync(destPath, got.buf);
    good++;
    console.log(`  ✅ ${s.dest} 已还原（${got.buf.length} 字节，md5 校验通过）`);
  }

  console.log(`\n结果：${good} 就位 / ${bad} 异常`);
  if (bad) {
    console.log('提示：归档源在 review/evidence/ 下；若确实缺失，需李老师重新提供原始账单。');
    process.exit(1);
  }
}

main();
