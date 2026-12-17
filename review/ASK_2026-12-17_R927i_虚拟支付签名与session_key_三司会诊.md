# 三司会诊：微信小程序虚拟支付（wx.requestVirtualPayment）签名与 session_key 取法

## 背景
- 小程序虚拟支付已注册；B号(prod)有 OfferID、现网 AppKey、道具。
- 已写 `cloudfunctions/common/xpaySign.js`：
  - signData = 紧凑 JSON{offerId,buyQuantity,env,currencyType,productId,goodsPrice,outTradeNo}
  - paySig = HMAC-SHA256(AppKey, 'requestVirtualPayment' + signData) → hex
  - signature = HMAC-SHA256(session_key, signData) → hex
- 卡点：`wx.login()` 只给 code；云函数 `cloud.getWXContext()` 拿不到 session_key，需服务端用 AppID+AppSecret 调 `https://api.weixin.qq.com/sns/jscode2session` 换 session_key。

## 请逐条回答（结论先行、简短）
A. `paySig` 与 `signature` 的公式是否就是官方口径？`requestVirtualPayment` 前缀对不对？字段/键序/类型（goodsPrice 单位、env、currencyType）有没有坑？
B. session_key 放云函数里用 AppSecret 调 code2Session 是否可行？AppSecret 放云函数环境变量是否安全/合规？有没有更简单可靠的做法（如云开发 wx.cloud 能力、或用云函数换取后短时缓存）？
C. `wx.requestVirtualPayment` 调起参数怎么组装（signData/paySig/signature 传给谁）？支付成功回调只代表调起成功吗？前端该怎么轮询确认到账？
D. 发货回调（xpayNotify）验签用什么密钥/算法？3 秒应答、幂等注意什么？
E. 只给"必须改/风险"清单（≤5 条），其余不用写。
