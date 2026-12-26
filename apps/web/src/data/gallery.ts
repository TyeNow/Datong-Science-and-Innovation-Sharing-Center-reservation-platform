/**
 * 首页「成果」区的活动图集。图片随 web 静态资源发布，不经过后端上传卷，
 * 避免活动照片因容器重建丢失。key 必须与 showcases 表里的 title 完全一致。
 */
export type ShowcaseGallery = {
  cover: string;
  images: string[];
  summary: string;
};

const series = (slug: string, count: number) =>
  Array.from({ length: count }, (_, i) => `/gallery/${slug}/${String(i + 1).padStart(2, '0')}.webp`);

const artTechFestival = series('art-tech-festival', 17);
const makerCourses = series('maker-courses', 15);
const awards = series('awards', 3);

// 独立体验站（GitHub Pages）不加载任何真实活动照片，图集映射置空；
// 演示成果的正文与封面由 demo-api.js 以原创 SVG 矢量插画提供。
const IS_DEMO_SITE =
  typeof window !== 'undefined' && Boolean((window as unknown as { __DEMO_SITE__?: unknown }).__DEMO_SITE__);

const ALL_SHOWCASE_GALLERIES: Record<string, ShowcaseGallery> = {
  '艺术科技节 · 创意作品展': {
    cover: artTechFestival[0],
    images: artTechFestival,
    summary: '学生创意作品集中亮相，机器人、机甲、生态造景与互动装置同场展示。',
  },
  '科创课程 · 课堂实录': {
    cover: makerCourses[0],
    images: makerCourses,
    summary: '从结构设计、电路调试到上机实践，记录同学们在科创课程里的动手过程。',
  },
  '科技节 · 表彰与颁奖': {
    cover: awards[0],
    images: awards,
    summary: '同创 AI 工作坊聘书颁发，以及科技节一等奖、特等奖获奖学生表彰。',
  },
};

export const SHOWCASE_GALLERIES: Record<string, ShowcaseGallery> = IS_DEMO_SITE ? {} : ALL_SHOWCASE_GALLERIES;
