export type MoneyCategoryType = 'expense' | 'income';

export const EXPENSE_CATEGORIES = ['餐饮', '通勤', '购物', '娱乐', '居家', '医疗', '住房', '数码', '其他'] as const;
export const INCOME_CATEGORIES = ['工资', '奖金', '理财', '红包', '兼职', '其他'] as const;

const EXPENSE_CATEGORY_ALIASES = [
  {
    category: '餐饮',
    keywords: ['餐饮', '早餐', '早饭', '午饭', '中饭', '晚饭', '晚餐', '夜宵', '外卖', '咖啡', '奶茶', '饮料', '水果', '零食', '买菜', '菜钱', '食材', '生鲜'],
  },
  {
    category: '通勤',
    keywords: ['通勤', '交通', '打车', '滴滴', '出租车', '地铁', '公交', '公交车', '单车', '高铁', '火车', '机票', '飞机', '油费', '加油', '停车', '高速', '过路费'],
  },
  {
    category: '购物',
    keywords: ['购物', '网购', '淘宝', '京东', '拼多多', '超市', '衣服', '鞋', '包', '护肤', '化妆品', '饰品', '礼物'],
  },
  {
    category: '娱乐',
    keywords: ['娱乐', '电影', '游戏', '演唱会', '剧本杀', 'ktv', '酒吧', '音乐', '视频会员', '会员'],
  },
  {
    category: '居家',
    keywords: ['居家', '水电', '电费', '水费', '燃气', '物业', '日用品', '清洁', '洗衣', '家具', '家居', '厨具', '维修'],
  },
  {
    category: '医疗',
    keywords: ['医疗', '医院', '挂号', '药', '药品', '体检', '牙科', '诊所', '医保'],
  },
  {
    category: '住房',
    keywords: ['住房', '房租', '租房', '房贷', '按揭', '公积金'],
  },
  {
    category: '数码',
    keywords: ['数码', '手机', '电脑', '平板', '键盘', '鼠标', '耳机', '相机', '硬盘', '软件', 'app', '云服务'],
  },
] as const;

const INCOME_CATEGORY_ALIASES = [
  { category: '工资', keywords: ['工资', '薪资', '薪水', '发薪', '到账工资'] },
  { category: '奖金', keywords: ['奖金', '绩效', '年终奖', '提成'] },
  { category: '理财', keywords: ['理财', '利息', '分红', '基金', '股票', '收益'] },
  { category: '红包', keywords: ['红包', '礼金', '转账'] },
  { category: '兼职', keywords: ['兼职', '外快', '副业', '接单'] },
] as const;

export function getMoneyCategories(type: MoneyCategoryType) {
  return type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
}

export function normalizeMoneyCategory(type: MoneyCategoryType, value: string | null | undefined, hint = '') {
  const categories = getMoneyCategories(type) as readonly string[];
  const rawCategory = cleanCategoryText(value);

  if (rawCategory && rawCategory !== '其他' && categories.includes(rawCategory)) {
    return rawCategory;
  }

  const searchText = `${rawCategory}${cleanCategoryText(hint)}`;
  const aliases = type === 'expense' ? EXPENSE_CATEGORY_ALIASES : INCOME_CATEGORY_ALIASES;
  const matchedAlias = aliases.find((rule) => rule.keywords.some((keyword) => searchText.includes(keyword)));

  if (matchedAlias) {
    return matchedAlias.category;
  }

  return rawCategory && categories.includes(rawCategory) ? rawCategory : '其他';
}

function cleanCategoryText(value: string | null | undefined) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, '').slice(0, 48) : '';
}
