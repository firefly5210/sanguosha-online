# 自定义武将立绘放置说明

将武将立绘图片放入本目录（assets/custom/generals/），服务端启动时会自动扫描并通过
GET /assets/manifest.json 提供给前端，无需修改任何代码即可自动替换内置默认卡面。

## 命名规范
格式：<generalId>.<ext>
支持扩展名：.png / .jpg / .jpeg / .webp（推荐竖版或 3:4 / 4:5 比例，分辨率 400x520 左右）

示例：
  jie_xusheng.jpg
  mou_huangzhong.png
  shen_zhaoyun.webp

## V1 全部 18 名武将 ID 对照表

### 高爆明星组（6 名）
| generalId        | 武将名   | 势力 | 体力 | 称号       |
|------------------|----------|------|------|------------|
| jie_xusheng      | 界徐盛   | 吴   | 4    | 江东的铁壁 |
| mou_huangzhong   | 谋黄忠   | 蜀   | 4    | 没金饮羽   |
| shen_zhaoyun     | 神赵云   | 神   | 2    | 神威如龙   |
| shen_ganning     | 神甘宁   | 神   | 3/6  | 江表虎臣   |
| xuyou            | 许攸     | 魏   | 3    | 恃才傲物   |
| liuzan           | 留赞     | 吴   | 4    | 灵魂歌王   |

### 核心界 / SP 组（12 名）
| generalId           | 武将名   | 势力 | 体力 | 称号       |
|---------------------|----------|------|------|------------|
| jie_sunquan         | 界孙权   | 吴   | 4    | 年轻的贤君 |
| jie_huanggai        | 界黄盖   | 吴   | 4    | 轻身为国   |
| jie_machao          | 界马超   | 蜀   | 4    | 一骑当千   |
| sp_zhaoyun          | SP赵云   | 群   | 3    | 白马先锋   |
| jie_caocao          | 界曹操   | 魏   | 4    | 魏武帝     |
| jie_zhangliao       | 界张辽   | 魏   | 4    | 前将军     |
| jie_guojia          | 界郭嘉   | 魏   | 3    | 早终的先知 |
| jie_simayi          | 界司马懿 | 魏   | 3    | 狼顾之鬼   |
| jie_lvbu            | 界吕布   | 群   | 5    | 武的化身   |
| jie_guanyu          | 界关羽   | 蜀   | 4    | 美髯公     |
| jie_zhouyu          | 界周瑜   | 吴   | 3    | 大都督     |
| jie_sunshangxiang   | 界孙尚香 | 吴   | 3    | 弓腰姬     |
