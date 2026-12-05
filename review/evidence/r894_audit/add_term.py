import io

paths = ['miniprogram/i18n/terms.js', 'specs/dev-specs/i18n/terms.js']
anchor = b'    grouponCostSnapshot:'
add = ('    grouponCostBadTip: \'\u8fd9\u5f20\u5361\u6709\u539f\u6599\u8fd8\u6ca1\u586b\u4ef7\uff0c\u6210\u672c\u7b97\u4e0d\u5168\uff0c'
       '\u5148\u56de\u6210\u672c\u5361\u8865\u9f50\u518d\u7b97\uff08\u4e0d\u7136\u6bdb\u5229\u7387\u4f1a\u663e\u793a\u6210 100%\uff09\',\r\n').encode('utf-8')

for p in paths:
    b = open(p, 'rb').read()
    i = b.find(anchor)
    print(p, 'anchor_at', i)
    if i < 0:
        print('  MISS')
        continue
    if b.find(b'grouponCostBadTip') >= 0:
        print('  already present, skip')
        continue
    b = b[:i] + add + b[i:]
    open(p, 'wb').write(b)
    print('  CRLF=', b.count(b'\r\n'), 'LF=', b.count(b'\n'))
