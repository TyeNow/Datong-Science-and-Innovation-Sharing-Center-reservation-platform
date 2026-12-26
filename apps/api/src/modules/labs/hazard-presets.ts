/**
 * 实验室安全隐患预设清单（平台统一维护，管理员在设置页逐间勾选）。
 * key 存进 labs.hazards，label/group/note 只用于界面展示，改文案不影响已有数据。
 */
export type HazardPreset = {
  key: string;
  label: string;
  group: string;
  note: string;
};

export type HazardTemplate = {
  key: string;
  name: string;
  note: string;
  hazards: string[];
};

export const HAZARD_PRESETS: HazardPreset[] = [
  { key: "chemical", label: "危化品", group: "化学品", note: "易燃、腐蚀、有毒等危险化学品与试剂" },
  { key: "compressed_gas", label: "高压气瓶", group: "化学品", note: "压缩气体、气瓶、减压阀" },
  { key: "electric", label: "用电安全", group: "设备与能源", note: "高压电源、裸露线路、大功率设备" },
  { key: "fire_heat", label: "明火高温", group: "设备与能源", note: "酒精灯、加热板、熔融物与烫伤" },
  { key: "mechanical", label: "机械伤害", group: "设备与能源", note: "机床、切割与旋转工具、飞溅物" },
  { key: "laser_light", label: "激光强光", group: "设备与能源", note: "激光、紫外灯、强光与眼部伤害" },
  { key: "bio", label: "生物安全", group: "生物与医学", note: "微生物培养、生物样本、实验动物" },
  { key: "bio_waste", label: "生物废弃物", group: "生物与医学", note: "培养物、锐器与生物废弃物处置" },
  { key: "glass_sharp", label: "玻璃锐器", group: "通用", note: "玻璃器皿、刀片、针头" },
  { key: "noise_dust", label: "噪声粉尘", group: "通用", note: "粉尘、噪声、挥发性气体" },
  { key: "radiation", label: "电离辐射", group: "特种风险", note: "放射源、X 射线装置" },
  { key: "cryogenic", label: "低温冻伤", group: "特种风险", note: "液氮、干冰、低温设备" },
  { key: "other", label: "其他风险", group: "通用", note: "其它需现场告知的安全隐患" },
];

/** 常见实验室类型的快捷组合，管理员可一键套用后再增删。 */
export const HAZARD_TEMPLATES: HazardTemplate[] = [
  {
    key: "chemistry",
    name: "化学实验室",
    note: "危化品、用电、明火高温、玻璃锐器",
    hazards: ["chemical", "electric", "fire_heat", "glass_sharp"],
  },
  {
    key: "biology",
    name: "生物实验室",
    note: "生物安全、生物废弃物、用电、玻璃锐器",
    hazards: ["bio", "bio_waste", "electric", "glass_sharp"],
  },
  {
    key: "physics",
    name: "物理 / 工程实验室",
    note: "用电、机械伤害、激光强光、明火高温",
    hazards: ["electric", "mechanical", "laser_light", "fire_heat"],
  },
  {
    key: "computer",
    name: "机房 / 通用教室",
    note: "用电安全、噪声粉尘",
    hazards: ["electric", "noise_dust"],
  },
];

export const HAZARD_KEYS = HAZARD_PRESETS.map((item) => item.key);

/** 把存储的 key 转成可直接展示的中文标签，兼容历史未登记 key。 */
export function hazardLabels(keys: string[] | null | undefined): string[] {
  const dict = new Map(HAZARD_PRESETS.map((item) => [item.key, item.label]));
  return (keys ?? []).map((key) => dict.get(key) ?? key);
}
