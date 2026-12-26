/**
 * 与网页端 apps/web/src/data/gallery.ts 保持一致的静态活动图库。
 * 后台还没填图文块时，用它把存量成果按「照片 + 说明」渲染成博客。
 * 图片走站点静态资源，不依赖容器上传卷。
 */
const HOST = 'https://dt.ty2c.com';

function series(slug, count) {
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1 < 10 ? `0${i + 1}` : `${i + 1}`;
    return `${HOST}/gallery/${slug}/${n}.webp`;
  });
}

const MAP = {
  '艺术科技节 · 创意作品展': {
    summary: '学生创意作品集中亮相，机器人、机甲、生态造景与互动装置同场展示。',
    images: series('art-tech-festival', 17),
  },
  '科创课程 · 课堂实录': {
    summary: '从结构设计、电路调试到上机实践，记录同学们在科创课程里的动手过程。',
    images: series('maker-courses', 15),
  },
  '科技节 · 表彰与颁奖': {
    summary: '同创 AI 工作坊聘书颁发，以及科技节一等奖、特等奖获奖学生表彰。',
    images: series('awards', 3),
  },
};

function galleryFor(title) {
  return MAP[title] || null;
}

module.exports = { galleryFor, HOST };
