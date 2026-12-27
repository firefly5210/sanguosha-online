import type { GeneralDef } from '../../skills/types.js';
import { jieXushengGeneral } from './jie_xusheng.js';
import { mouHuangzhongGeneral } from './mou_huangzhong.js';
import { shenZhaoyunGeneral } from './shen_zhaoyun.js';
import { shenGanningGeneral } from './shen_ganning.js';
import { xuyouGeneral } from './xuyou.js';
import { liuzanGeneral } from './liuzan.js';

/**
 * The 6 V1 high-burst Star Generals:
 * 界徐盛, 谋黄忠, 神赵云, 神甘宁, 许攸, 留赞.
 */
export const STAR_GENERALS: GeneralDef[] = [
  jieXushengGeneral,
  mouHuangzhongGeneral,
  shenZhaoyunGeneral,
  shenGanningGeneral,
  xuyouGeneral,
  liuzanGeneral,
];

export {
  jieXushengGeneral,
  mouHuangzhongGeneral,
  shenZhaoyunGeneral,
  shenGanningGeneral,
  xuyouGeneral,
  liuzanGeneral,
};
