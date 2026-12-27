# 自定义武将技能与阵亡语音放置说明

将音频文件放入本目录（assets/custom/audio/），服务端启动时会自动扫描并汇总到
GET /assets/manifest.json。触发技能或阵亡时，若存在多条编号语音会自动随机轮播；
缺失时自动回退到前端内置 Web Audio 合成音效。

## 命名规范
支持扩展名：.mp3 / .ogg / .wav

1. 技能语音：
   <generalId>_<skillId>_<序号>.<ext>   （序号如 1、2；也兼容无序号 <generalId>_<skillId>.<ext>）
   示例：
     jie_xusheng_pojun_1.mp3
     jie_xusheng_pojun_2.mp3
     shen_zhaoyun_longhun_1.ogg

2. 阵亡语音：
   <generalId>_die.<ext>
   示例：
     jie_xusheng_die.mp3
     xuyou_die.wav

3. 基本牌 / 锦囊牌出牌语音（可选覆盖内置 `packages/client/public/audio/cards/*.mp3`）：
   card_<cardName>[_<序号>].<ext>
   示例：
     card_sha.mp3 / card_sha_1.mp3
     card_sha_fire.mp3
     card_sha_thunder.mp3
     card_shan.mp3
     card_wuxie_keji.mp3

## V1 18 名武将与技能 ID 对照表

- jie_xusheng       (界徐盛)   : pojun (破军)
- mou_huangzhong    (谋黄忠)   : liegong_mou (烈弓)
- shen_zhaoyun      (神赵云)   : juejing (绝境), longhun (龙魂)
- shen_ganning      (神甘宁)   : poxi (魄袭), jieying (劫营)
- xuyou             (许攸)     : chenglue (成略), shicai (恃才), cunmu (寸目)
- liuzan            (留赞)     : fenyin (奋音)
- jie_sunquan       (界孙权)   : zhiheng (制衡)
- jie_huanggai      (界黄盖)   : kurou (苦肉), zhaxiang (诈降)
- jie_machao        (界马超)   : mashu (马术), tieqi (铁骑)
- sp_zhaoyun        (SP赵云)   : longdan (龙胆), chongzhen (冲阵)
- jie_caocao        (界曹操)   : jianxiong (奸雄)
- jie_zhangliao     (界张辽)   : tuxi (突袭)
- jie_guojia        (界郭嘉)   : tiandu (天妒), yiji (遗计)
- jie_simayi        (界司马懿) : fankui (反馈), guicai (鬼才)
- jie_lvbu          (界吕布)   : wushuang (无双), liyu (利驭)
- jie_guanyu        (界关羽)   : wusheng (武圣), yijue (义绝)
- jie_zhouyu        (界周瑜)   : yingzi (英姿), fanjian (反间)
- jie_sunshangxiang (界孙尚香) : jieyin (结姻), xiaoji (枭姬)
