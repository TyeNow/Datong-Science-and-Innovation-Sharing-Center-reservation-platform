/**
 * V2.4 · 实验前安全检查表（检查项定义）
 *
 * 背景：现在系统里只有「已知悉安全要求」这一层——学生勾一个框，表示他知道有危险。
 * 但真实实验室里，通风、护目镜、灭火器位置、危化品柜这几项是要动手确认的，
 * 勾一个框不构成任何现场检查。
 *
 * 本文件是检查项的唯一真源：按 labs.hazards 的危险标签自动生成对应清单。
 * key 是稳定标识（存进 v2_safety_checks.item_key），label/note 只用于展示，
 * 改文案不影响历史记录。
 */

export type SafetyCheckItem = {
  /** 稳定标识 */
  key: string;
  /** 展示文案 */
  label: string;
  /** 现场怎么确认的说明 */
  hint: string;
  /** 属于哪个危险标签（用于自动生成清单） */
  hazard: string;
  /** 是否为阻断项：未确认不能推进到归档 */
  blocking: boolean;
};

/**
 * 通用检查项：每间实验室都要做，与具体危险标签无关。
 * 这一组是安全底线，不允许实验室配置关掉。
 */
export const SAFETY_BASELINE_ITEMS: SafetyCheckItem[] = [
  {
    key: "baseline_emergency_exits",
    label: "安全出口与疏散通道畅通",
    hint: "出口标识清晰，通道与门口无堆物遮挡",
    hazard: "baseline",
    blocking: true,
  },
  {
    key: "baseline_fire_equipment",
    label: "灭火器与消防器材位置可达",
    hint: "灭火器在位、未过期、取用通道无遮挡",
    hazard: "baseline",
    blocking: true,
  },
  {
    key: "baseline_ppe",
    label: "护目镜与防护服到位",
    hint: "按本节实验要求取用，数量足够且完好",
    hazard: "baseline",
    blocking: true,
  },
  {
    key: "baseline_ventilation",
    label: "通风设施正常开启",
    hint: "通风柜风量正常，排风无异常",
    hazard: "baseline",
    blocking: false,
  },
  {
    key: "baseline_spill_kit",
    label: "泄漏处理与清洁工具就位",
    hint: "洗眼器、抹布、吸污材料、废液桶状态正常",
    hazard: "baseline",
    blocking: false,
  },
];

/** 按危险标签生成的专属检查项。 */
export const SAFETY_HAZARD_ITEMS: SafetyCheckItem[] = [
  {
    key: "chemical_cabinet_locked",
    label: "危化品柜已上锁、标签朝外",
    hint: "柜门关闭上锁，试剂标签完整无脱落",
    hazard: "chemical",
    blocking: true,
  },
  {
    key: "chemical_spill_response",
    label: "化学品泄漏处置流程已确认",
    hint: "知道该用什么吸收材料、废液放哪里",
    hazard: "chemical",
    blocking: true,
  },
  {
    key: "chemical_waste_separated",
    label: "废液分类收集容器到位",
    hint: "酸碱、有机、含重金属分别收集，容器未混装",
    hazard: "chemical",
    blocking: false,
  },
  {
    key: "compressed_gas_secured",
    label: "气瓶固定牢靠、减压阀正常",
    hint: "气瓶直立并有固定绳，减压阀无漏气",
    hazard: "compressed_gas",
    blocking: true,
  },
  {
    key: "electric_circuit_checked",
    label: "电路与接地检查通过",
    hint: "无破损线缆、无裸露接头，大功率设备接地良好",
    hazard: "electric",
    blocking: true,
  },
  {
    key: "electric_power_off",
    label: "非在用设备已断电",
    hint: "离开前不用的加热、电机类设备已关闭",
    hazard: "electric",
    blocking: false,
  },
  {
    key: "fire_heat_fireproof_mat",
    label: "隔热垫与灭火毯到位",
    hint: "明火与高温操作台面铺隔热垫",
    hazard: "fire_heat",
    blocking: true,
  },
  {
    key: "fire_heat_extinguisher_ready",
    label: "酒精灯周边无可燃物",
    hint: "台面无纸巾、衣物等易燃物，酒精灯盖已备",
    hazard: "fire_heat",
    blocking: true,
  },
  {
    key: "mechanical_guard_checked",
    label: "旋转与切割部位防护罩到位",
    hint: "防护罩、卡盘、砂轮片完好且安装到位",
    hazard: "mechanical",
    blocking: true,
  },
  {
    key: "mechanical_no_loose_clothing",
    label: "收紧袖口长发、移除饰品",
    hint: "避免卷入，必要时束发摘手表项链",
    hazard: "mechanical",
    blocking: false,
  },
  {
    key: "laser_light_eye_protection",
    label: "激光与紫外防护到位",
    hint: "遮光罩、防护镜或屏蔽板到位，无直视",
    hazard: "laser_light",
    blocking: true,
  },
  {
    key: "laser_light_signage",
    label: "光源警示标识已张贴",
    hint: "门口与设备处标识可见",
    hazard: "laser_light",
    blocking: false,
  },
  {
    key: "bio_handwash_station",
    label: "洗手消毒设施可用",
    hint: "洗手池与消毒液可用，纸巾充足",
    hazard: "bio",
    blocking: true,
  },
  {
    key: "bio_sterile_workspace",
    label: "无菌操作区已清洁",
    hint: "台面无残留，操作区已消毒",
    hazard: "bio",
    blocking: true,
  },
  {
    key: "bio_waste_disposal_ready",
    label: "生物废弃物与锐器收集容器到位",
    hint: "黄色医疗废物袋、锐器盒在位且未过满",
    hazard: "bio_waste",
    blocking: true,
  },
  {
    key: "bio_waste_sealed_bags",
    label: "废弃物已密封标识",
    hint: "废物袋扎口、贴标签，不与生活垃圾混放",
    hazard: "bio_waste",
    blocking: false,
  },
  {
    key: "glass_sharp_tools_counted",
    label: "玻璃器皿与锐器清点完毕",
    hint: "使用前后数量一致，破损立即报告",
    hazard: "glass_sharp",
    blocking: true,
  },
  {
    key: "glass_sharp_heat_safe_gloves",
    label: "耐热手套与护目镜可取用",
    hint: "涉及热处理时手套与护目镜必须取用",
    hazard: "glass_sharp",
    blocking: false,
  },
  {
    key: "noise_dust_mask_ready",
    label: "口罩与通风到位",
    hint: "粉尘或挥发性气体作业时口罩佩戴、强制排风开启",
    hazard: "noise_dust",
    blocking: true,
  },
  {
    key: "radiation_warning_sign",
    label: "辐射警示标识与联锁有效",
    hint: "警示灯正常，无关人员已清场",
    hazard: "radiation",
    blocking: true,
  },
  {
    key: "radiation_monitoring_in_range",
    label: "剂量监测读数在正常范围",
    hint: "读数正常，超标立即停用并报告",
    hazard: "radiation",
    blocking: true,
  },
  {
    key: "cryogenic_ppe_ready",
    label: "低温防护用品到位",
    hint: "防低温手套、面罩已备，通风良好",
    hazard: "cryogenic",
    blocking: true,
  },
  {
    key: "cryogenic_ventilated_storage",
    label: "低温物品存放符合要求",
    hint: "不密闭存放、远离热源，容器无破损",
    hazard: "cryogenic",
    blocking: false,
  },
  {
    key: "other_site_briefing",
    label: "本节特有风险已由教师现场告知",
    hint: "教师已说明本节特有风险与应急处置",
    hazard: "other",
    blocking: true,
  },
];

export const ALL_SAFETY_CHECK_ITEMS: SafetyCheckItem[] = [
  ...SAFETY_BASELINE_ITEMS,
  ...SAFETY_HAZARD_ITEMS,
];

const ITEM_MAP = new Map(ALL_SAFETY_CHECK_ITEMS.map((item) => [item.key, item]));

/**
 * 按危险标签生成该实验室的检查清单。
 *
 * 通用底线项无条件全给——安全出口、灭火器、护目镜这些不是「这间实验室有化学风险才要检查」，
 * 每间实验室都要做。危险标签只决定额外追加哪些专属项。
 */
export function buildChecklist(hazards: string[] | null | undefined): SafetyCheckItem[] {
  const keys = new Set((hazards ?? []).filter((h) => typeof h === "string" && h.length > 0));
  const extra = SAFETY_HAZARD_ITEMS.filter((item) => keys.has(item.hazard));
  return [...SAFETY_BASELINE_ITEMS, ...extra];
}

/** 取检查项定义；历史数据里的未知 key 也要能读出来，不能崩。 */
export function safetyItemByKey(key: string): SafetyCheckItem | null {
  return ITEM_MAP.get(key) ?? null;
}

/** 把 key 列表转成可展示文案，未知 key 原样返回（便于排查历史脏数据）。 */
export function safetyItemLabels(keys: string[] | null | undefined): string[] {
  return (keys ?? []).map((key) => safetyItemByKey(key)?.label ?? key);
}
