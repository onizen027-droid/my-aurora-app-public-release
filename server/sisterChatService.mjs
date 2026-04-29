function getShanghaiNow() {
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(new Date())
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    dateTime: `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`,
    hour: Number(parts.hour),
  };
}

function getPreferredModel(providerConfig) {
  return providerConfig.reasonerModel || providerConfig.model;
}

function buildModelUsageLabel(providerConfig, model) {
  const modelLabel = normalizeModelLabel(model, getPreferredModel(providerConfig));
  const providerLabel = normalizeModelLabel(providerConfig?.label, null);

  return [providerLabel, modelLabel].filter(Boolean).join(' · ') || null;
}

function normalizeProvider(value) {
  return value === 'deepseek' || value === 'mimo' ? value : 'mimo';
}

function normalizeCostMode(value) {
  return value === 'quality' ? 'quality' : 'balanced';
}

function usesBalancedCostMode(providerConfig) {
  return providerConfig.costMode !== 'quality';
}

function normalizeModelLabel(value, fallbackValue = null) {
  if (typeof value !== 'string') {
    return fallbackValue;
  }

  const cleaned = value.trim();
  return cleaned || fallbackValue;
}

function clipErrorBody(value, maxLength = 420) {
  const cleaned = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}

async function readJsonResponse(response, providerLabel, fallbackMessage) {
  const responseText = await response.text();

  try {
    return responseText ? JSON.parse(responseText) : {};
  } catch (error) {
    const bodyHint = clipErrorBody(responseText);
    throw new Error(
      `${providerLabel} ${response.status}: ${
        bodyHint ? `接口返回了非 JSON 内容：${bodyHint}` : fallbackMessage
      }`,
    );
  }
}

function normalizeReply(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeMemoryText(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
}

function normalizeMemoryAction(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const text = normalizeMemoryText(value.text ?? value.memory ?? value.content);
  if (value.operation !== 'create' || !text) {
    return null;
  }

  const receipt = normalizeReply(value.receipt).slice(0, 160) || `已记长期记忆 · ${text}`;

  return {
    operation: 'create',
    receipt,
    text,
  };
}

const EMOJI_TO_KAOMOJI_RULES = [
  { pattern: /(?:🤣|😂|😆|😹|😄|😁|😀|😃)+/gu, replacement: 'XD' },
  { pattern: /(?:😊|☺️|🙂|😌|🌷|🌸|🌼)+/gu, replacement: '(=^_^=)' },
  { pattern: /(?:🥰|😍|😘|😚|😗|💗|💖|💘|💝|💞|💕|❤|❤️|♥)+/gu, replacement: '(♡˙︶˙♡)' },
  { pattern: /(?:😭|🥲|😢|😿)+/gu, replacement: '(T_T)' },
  { pattern: /(?:😞|😔|☹️|🙁|😟|🥺)+/gu, replacement: '(｡•́︿•̀｡)' },
  { pattern: /(?:😳|🫣|🙈|☺)+/gu, replacement: '(*////▽////*)' },
  { pattern: /(?:😤|😠|😡)+/gu, replacement: '(-_-#)' },
  { pattern: /(?:😅|😓|😥|💦)+/gu, replacement: '(￣▽￣;)' },
  { pattern: /(?:😴|🥱|💤)+/gu, replacement: '(-_-) zzz' },
  { pattern: /(?:🤔|🧐)+/gu, replacement: '(¬_¬)' },
  { pattern: /(?:😮|😯|😲|😱)+/gu, replacement: '(O_O;)' },
  { pattern: /(?:😎|😏)+/gu, replacement: '(￣▽￣)' },
  { pattern: /(?:👍|👌|🙌|✨|⭐|🌟)+/gu, replacement: '(๑•̀ㅂ•́)و' },
  { pattern: /(?:🎉|🎊|🥳)+/gu, replacement: 'ヾ(≧▽≦*)o' },
  { pattern: /(?:🙏)+/gu, replacement: 'm(_ _)m' },
  { pattern: /(?:🤗|🫂)+/gu, replacement: '(っ˘ω˘ς )' },
];

const EMOJI_FALLBACK_PATTERN =
  /[\u{1F300}-\u{1F5FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function replaceEmojiWithKaomoji(text) {
  let nextText = normalizeReply(text);

  if (!nextText) {
    return '';
  }

  for (const rule of EMOJI_TO_KAOMOJI_RULES) {
    nextText = nextText.replace(rule.pattern, ` ${rule.replacement} `);
  }

  return nextText
    .replace(EMOJI_FALLBACK_PATTERN, ' (・ω・) ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;!?，。！？])/g, '$1')
    .trim();
}

function normalizeLabel(value, fallbackValue, maxLength) {
  if (typeof value !== 'string') {
    return fallbackValue;
  }

  const cleaned = value.trim().replace(/\s+/g, '');
  return cleaned ? cleaned.slice(0, maxLength) : fallbackValue;
}

function normalizeSpacedText(value, maxLength) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, maxLength) : '';
}

const MONEY_CATEGORIES = {
  expense: ['餐饮', '通勤', '购物', '娱乐', '居家', '医疗', '住房', '数码', '其他'],
  income: ['工资', '奖金', '理财', '红包', '兼职', '其他'],
};

const MONEY_CATEGORY_ALIASES = {
  expense: [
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
  ],
  income: [
    { category: '工资', keywords: ['工资', '薪资', '薪水', '发薪', '到账工资'] },
    { category: '奖金', keywords: ['奖金', '绩效', '年终奖', '提成'] },
    { category: '理财', keywords: ['理财', '利息', '分红', '基金', '股票', '收益'] },
    { category: '红包', keywords: ['红包', '礼金', '转账'] },
    { category: '兼职', keywords: ['兼职', '外快', '副业', '接单'] },
  ],
};

function normalizeMoneyCategory(type, value, hint = '') {
  const categories = MONEY_CATEGORIES[type] ?? MONEY_CATEGORIES.expense;
  const rawCategory = normalizeLabel(value, '', 48);

  if (rawCategory && rawCategory !== '其他' && categories.includes(rawCategory)) {
    return rawCategory;
  }

  const searchText = `${rawCategory}${normalizeLabel(hint, '', 48)}`;
  const matchedAlias = (MONEY_CATEGORY_ALIASES[type] ?? []).find((rule) =>
    rule.keywords.some((keyword) => searchText.includes(keyword)),
  );

  if (matchedAlias) {
    return matchedAlias.category;
  }

  return rawCategory && categories.includes(rawCategory) ? rawCategory : '其他';
}

function normalizeDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value
    : getShanghaiNow().date;
}

function formatAmount(amount) {
  return amount.toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  });
}

function summarizeAction(action) {
  if (action.operation === 'delete') {
    return action.kind === 'weight'
      ? `删除体重记录 ${action.targetLabel || action.targetId}`
      : `删除记账记录 ${action.targetLabel || action.targetId}`;
  }

  if (action.operation === 'update') {
    if (action.kind === 'weight') {
      return `修改体重记录为 ${action.record.weight.toFixed(1)}kg${
        action.record.note ? `，备注 ${action.record.note}` : ''
      }`;
    }

    return `修改记账记录为 ${action.record.type === 'income' ? '收入' : '支出'} ￥${formatAmount(
      action.record.amount,
    )}，分类 ${action.record.category}${action.record.note ? `，备注 ${action.record.note}` : ''}`;
  }

  if (action.kind === 'weight') {
    return `体重 ${action.record.weight.toFixed(1)}kg${action.record.note ? `，备注 ${action.record.note}` : ''}`;
  }

  return `${action.record.type === 'income' ? '收入' : '支出'} ￥${formatAmount(action.record.amount)}，分类 ${action.record.category}${
    action.record.note ? `，备注 ${action.record.note}` : ''
  }`;
}

function summarizeMusicAction(action) {
  if (action.operation === 'liked') {
    return 'play liked songs';
  }

  if (action.operation === 'daily') {
    return 'play daily recommendations';
  }

  if (action.operation === 'playlist') {
    return `play playlist ${action.playlistName || action.query || action.playlistId || ''}`.trim();
  }

  if (action.operation === 'recommend') {
    return `${action.radio ? 'start radio from' : 'recommend/play'} ${action.query || action.candidates?.[0] || 'music'}`;
  }

  return `${action.radio ? 'start radio from' : 'search/play'} ${action.query || action.candidates?.[0] || 'music'}`;
}

function normalizeTargetId(value) {
  if (typeof value !== 'string') {
    return '';
  }

  const cleaned = value.trim();
  return cleaned && cleaned.length <= 120 && !/\s/.test(cleaned) ? cleaned : '';
}

function getActionTargetId(value) {
  if (typeof value === 'string') {
    return normalizeTargetId(value);
  }

  if (!value || typeof value !== 'object') {
    return '';
  }

  return normalizeTargetId(
    value.targetId ??
      value.updateTargetId ??
      value.deleteTargetId ??
      value.id ??
      value.record?.targetId ??
      value.record?.id ??
      value.target?.targetId ??
      value.target?.id,
  );
}

function getActionRecordPayload(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  return value.record ?? value.updates ?? value.patch ?? value;
}

function hasOwnValue(value, key) {
  return Boolean(value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, key));
}

function normalizeComparableText(value) {
  return normalizeReply(value)
    .toLowerCase()
    .replace(/[`~!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?，。！？、：；“”‘’（）【】《》\s]/g, '');
}

function buildTextBigrams(value) {
  const normalizedValue = normalizeComparableText(value);

  if (!normalizedValue) {
    return new Set();
  }

  if (normalizedValue.length === 1) {
    return new Set([normalizedValue]);
  }

  const bigrams = new Set();

  for (let index = 0; index < normalizedValue.length - 1; index += 1) {
    bigrams.add(normalizedValue.slice(index, index + 2));
  }

  return bigrams;
}

function getTextSimilarityScore(left, right) {
  const leftBigrams = buildTextBigrams(left);
  const rightBigrams = buildTextBigrams(right);

  if (leftBigrams.size === 0 || rightBigrams.size === 0) {
    return 0;
  }

  let overlapCount = 0;

  for (const bigram of leftBigrams) {
    if (rightBigrams.has(bigram)) {
      overlapCount += 1;
    }
  }

  return (2 * overlapCount) / (leftBigrams.size + rightBigrams.size);
}

function isReasoningTooSimilar(reasoning, reply) {
  const normalizedReasoning = normalizeComparableText(reasoning);
  const normalizedReply = normalizeComparableText(reply);

  if (!normalizedReasoning || !normalizedReply) {
    return false;
  }

  if (normalizedReasoning === normalizedReply) {
    return true;
  }

  const shorterText =
    normalizedReasoning.length <= normalizedReply.length ? normalizedReasoning : normalizedReply;
  const longerText =
    normalizedReasoning.length > normalizedReply.length ? normalizedReasoning : normalizedReply;

  if (shorterText.length >= 12 && longerText.includes(shorterText)) {
    return true;
  }

  return getTextSimilarityScore(normalizedReasoning, normalizedReply) >= 0.72;
}

function prepareDisplayedReasoning(reasoning) {
  const cleanedReasoning = normalizeReply(reasoning);

  return cleanedReasoning || null;
}

function hasChineseCharacters(value) {
  return /[\u3400-\u9fff]/.test(value);
}

function shouldTranslateReasoning(reasoning) {
  if (!reasoning) {
    return false;
  }

  const latinLetterCount = (reasoning.match(/[A-Za-z]/g) || []).length;
  const chineseCharacterCount = (reasoning.match(/[\u3400-\u9fff]/g) || []).length;

  if (latinLetterCount < 12) {
    return false;
  }

  if (!chineseCharacterCount) {
    return latinLetterCount >= Math.floor(reasoning.length * 0.25);
  }

  return latinLetterCount >= Math.max(18, chineseCharacterCount * 0.35);
}

function hasAmbiguousFirstPersonReasoning(reasoning) {
  if (!reasoning || !hasChineseCharacters(reasoning)) {
    return false;
  }

  return /(^|[\s，。！？；：、（(])我(?:会|要|想|需|应该|得|可以|先|判断|看|回复|给|保持|避免|确认|选择|决定|注意|理解|接住|问|说|用|输出|总结|解释|翻译|检查|提醒|承认|继续|不能|不应|不要|最好|必须|还|没|是|在|把|只|来|将)/.test(
    reasoning,
  ) || /(^|[\s，。！？；：、（(])我的/.test(reasoning);
}

function rewriteDisplayedReasoningPerspective(reasoning) {
  if (!hasAmbiguousFirstPersonReasoning(reasoning)) {
    return reasoning;
  }

  return reasoning
    .replace(/(^|[\s，。！？；：、（(])我的/g, '$1Aurora的')
    .replace(
      /(^|[\s，。！？；：、（(])我(?=会|要|想|需|应该|得|可以|先|判断|看|回复|给|保持|避免|确认|选择|决定|注意|理解|接住|问|说|用|输出|总结|解释|翻译|检查|提醒|承认|继续|不能|不应|不要|最好|必须|还|没|是|在|把|只|来|将)/g,
      '$1Aurora',
    );
}

const REASONING_FIELD_NAMES = new Set([
  'reasoning',
  'reasoning_content',
  'reasoning_text',
  'reasoningContent',
  'reasoningText',
  'thinking',
  'thought',
  'thoughts',
]);

const REASONING_METADATA_FIELD_NAMES = new Set(['id', 'index', 'signature', 'type']);

function collectReasoningText(value, options = {}) {
  const { insideReasoning = false } = options;

  if (typeof value === 'string') {
    const cleanedValue = normalizeReply(value);
    return insideReasoning && cleanedValue ? [cleanedValue] : [];
  }

  if (!value || typeof value !== 'object') {
    return [];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => collectReasoningText(item, { insideReasoning }));
  }

  return Object.entries(value).flatMap(([entryKey, entryValue]) => {
    if (REASONING_METADATA_FIELD_NAMES.has(entryKey)) {
      return [];
    }

    const nextInsideReasoning = insideReasoning || REASONING_FIELD_NAMES.has(entryKey);
    return collectReasoningText(entryValue, {
      insideReasoning: nextInsideReasoning,
    });
  });
}

function extractReasoningText(value) {
  return collectReasoningText(value).filter(Boolean).join('\n\n') || null;
}

function splitEmbeddedReasoning(content) {
  const rawContent = normalizeReply(content);
  if (!rawContent) {
    return {
      content: '',
      reasoning: null,
    };
  }

  const reasoningParts = [];
  const strippedContent = rawContent
    .replace(/<(think|thinking|reasoning|thought)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_match, _tagName, reasoning) => {
      const cleanedReasoning = normalizeReply(reasoning);
      if (cleanedReasoning) {
        reasoningParts.push(cleanedReasoning);
      }

      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    content: strippedContent,
    reasoning: reasoningParts.join('\n\n') || null,
  };
}

function parseJsonContent(content) {
  if (!content) {
    return null;
  }

  const trimmed = content.trim();
  const normalized = trimmed.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/, '').trim();

  const candidates = [normalized];

  const firstBraceIndex = normalized.indexOf('{');
  const lastBraceIndex = normalized.lastIndexOf('}');
  if (firstBraceIndex >= 0 && lastBraceIndex > firstBraceIndex) {
    candidates.push(normalized.slice(firstBraceIndex, lastBraceIndex + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      continue;
    }
  }

  return null;
}

function buildMoneyAction(record) {
  if (!record || typeof record !== 'object') {
    return null;
  }

  const amount = Number(record.amount);
  const type = record.type === 'income' ? 'income' : record.type === 'expense' ? 'expense' : null;
  const note = normalizeLabel(record.note, '', 24);
  const category = type ? normalizeMoneyCategory(type, record.category, note) : '其他';
  const date = normalizeDate(record.date);

  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000 || !type) {
    return null;
  }

  return {
    kind: 'money',
    operation: 'create',
    receipt: `已记${type === 'income' ? '收入' : '支出'} · ￥${formatAmount(amount)} · ${category}`,
    record: {
      amount: Number(amount.toFixed(2)),
      category,
      date,
      note,
      type,
    },
  };
}

function buildWeightAction(record) {
  if (!record || typeof record !== 'object') {
    return null;
  }

  const weight = Number(record.weight);
  const note = normalizeLabel(record.note, '', 24);
  const date = normalizeDate(record.date);

  if (!Number.isFinite(weight) || weight < 20 || weight > 300) {
    return null;
  }

  return {
    kind: 'weight',
    operation: 'create',
    receipt: `已记体重 · ${weight.toFixed(1)} kg`,
    record: {
      date,
      note,
      weight: Number(weight.toFixed(1)),
    },
  };
}

function normalizeConfidence(value) {
  return value === 'high' || value === 'medium' || value === 'low' ? value : 'medium';
}

function normalizePlanIntent(value) {
  return value === 'record_money' ||
    value === 'record_weight' ||
    value === 'delete_money' ||
    value === 'delete_weight' ||
    value === 'update_money' ||
    value === 'update_weight' ||
    value === 'music_daily' ||
    value === 'music_liked' ||
    value === 'music_playlist' ||
    value === 'music_recommend' ||
    value === 'music_search' ||
    value === 'clarify' ||
    value === 'chat'
    ? value
    : 'chat';
}

function isRecordPlanIntent(intent) {
  return (
    intent === 'record_money' ||
    intent === 'record_weight' ||
    intent === 'delete_money' ||
    intent === 'delete_weight' ||
    intent === 'update_money' ||
    intent === 'update_weight'
  );
}

function isMusicPlanIntent(intent) {
  return intent.startsWith('music_');
}

function normalizeMusicAction(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const operation =
    value.operation === 'daily' ||
    value.operation === 'liked' ||
    value.operation === 'playlist' ||
    value.operation === 'recommend' ||
    value.operation === 'search'
      ? value.operation
      : value.type === 'daily' ||
          value.type === 'liked' ||
          value.type === 'playlist' ||
          value.type === 'recommend' ||
          value.type === 'search'
        ? value.type
        : null;

  if (!operation) {
    return null;
  }

  const query = normalizeSpacedText(value.query, 120);
  const playlistName = normalizeSpacedText(value.playlistName ?? value.name, 80);
  const candidates = Array.isArray(value.candidates)
    ? value.candidates.map((item) => normalizeSpacedText(item, 100)).filter(Boolean).slice(0, 6)
    : [];
  const playlistId = Number(value.playlistId);
  const normalizedPlaylistId = Number.isFinite(playlistId) && playlistId > 0 ? playlistId : null;

  if ((operation === 'search' || operation === 'recommend') && !query && candidates.length === 0) {
    return null;
  }

  if (operation === 'playlist' && !playlistName && !query && !normalizedPlaylistId) {
    return null;
  }

  return {
    autoplay: value.autoplay !== false,
    candidates,
    operation,
    playlistId: normalizedPlaylistId,
    playlistName,
    query,
    radio: value.radio === true,
    radioSeed: normalizeSpacedText(value.radioSeed ?? value.seed, 160),
    reason: normalizeSpacedText(value.reason, 160),
    selectionMode: value.selectionMode === 'ask' ? 'ask' : 'best',
  };
}

function normalizeConversationPlan(value, referenceContext) {
  if (!value || typeof value !== 'object') {
    return {
      action: null,
      confidence: 'medium',
      intent: 'chat',
      memoryAction: null,
      musicAction: null,
      reply: '',
    };
  }

  const intent = normalizePlanIntent(value.intent);

  const action =
    intent === 'record_money'
      ? buildMoneyAction(value.record)
      : intent === 'record_weight'
        ? buildWeightAction(value.record)
        : intent === 'delete_money'
          ? buildDeleteAction(
              'money',
              value.targetId ?? value.deleteTargetId ?? value.record ?? value.target,
              referenceContext,
            )
          : intent === 'delete_weight'
            ? buildDeleteAction(
                'weight',
                value.targetId ?? value.deleteTargetId ?? value.record ?? value.target,
                referenceContext,
              )
            : intent === 'update_money'
              ? buildUpdateAction('money', value, referenceContext)
              : intent === 'update_weight'
                ? buildUpdateAction('weight', value, referenceContext)
                : null;
  const musicAction = normalizeMusicAction(value.musicAction ?? value.music ?? value.music_action);

  const normalizedIntent =
    (intent === 'record_money' ||
      intent === 'record_weight' ||
      intent === 'delete_money' ||
      intent === 'delete_weight' ||
      intent === 'update_money' ||
      intent === 'update_weight') &&
    !action
      ? 'clarify'
      : intent.startsWith('music_') && !musicAction
        ? 'clarify'
      : intent;

  return {
    action,
    confidence: normalizeConfidence(value.confidence),
    intent: normalizedIntent,
    memoryAction: normalizeMemoryAction(value.memoryAction ?? value.memory),
    musicAction,
    reply: normalizeReply(value.reply),
  };
}

function getPlanRepairReason(rawPlan, normalizedPlan) {
  if (!rawPlan || typeof rawPlan !== 'object') {
    return normalizedPlan.action || normalizedPlan.musicAction ? '' : '上一版不是可解析的 JSON。';
  }

  const rawIntent = normalizePlanIntent(rawPlan.intent);

  if (isRecordPlanIntent(rawIntent) && !normalizedPlan.action) {
    return `上一版选择了 ${rawIntent}，但没有给出可执行的 action/record/targetId。`;
  }

  if (isMusicPlanIntent(rawIntent) && !normalizedPlan.musicAction) {
    return `上一版选择了 ${rawIntent}，但没有给出可执行的 musicAction。`;
  }

  return '';
}

function getAutopilotRepairReason(messages, normalizedPlan) {
  if (normalizedPlan.action || normalizedPlan.musicAction) {
    return '';
  }

  const latestUserMessage = getLatestUserMessage(messages);
  if (!latestUserMessage) {
    return '';
  }

  const latestText = latestUserMessage.text;
  const contextText = buildRecentContextText(messages);
  const combinedText = `${contextText} ${latestText}`;

  if (isNonActionMention(latestText)) {
    return '';
  }

  if (hasMusicExecutionRequest(latestText)) {
    return '上一版没有生成 musicAction，但哥哥这轮很可能是在让 Aurora 自动选歌或播放音乐。';
  }

  const amount = extractFirstAmount(latestText);
  if (Number.isFinite(amount) && hasMoneyContext(combinedText)) {
    return '上一版没有生成记账 action，但哥哥这轮很可能是在让 Aurora 自动记账。';
  }

  const weightValue = extractWeightValue(latestText, contextText);
  if (Number.isFinite(weightValue)) {
    return '上一版没有生成体重 action，但哥哥这轮很可能是在让 Aurora 自动记体重。';
  }

  return '';
}

function formatMoneyCandidate(candidate) {
  return `${candidate.date} ${candidate.type === 'income' ? '收入' : '支出'} ￥${formatAmount(candidate.amount)} · ${
    candidate.category
  }${candidate.note ? ` · ${candidate.note}` : ''}`;
}

function formatWeightCandidate(candidate) {
  return `${candidate.date} ${candidate.weight.toFixed(1)}kg${candidate.note ? ` · ${candidate.note}` : ''}`;
}

function formatDeleteCandidate(candidate, kind) {
  return kind === 'weight' ? formatWeightCandidate(candidate) : formatMoneyCandidate(candidate);
}

function findDeleteCandidate(referenceContext, kind, targetId) {
  const candidates =
    kind === 'weight' ? referenceContext?.weightDeleteCandidates : referenceContext?.moneyDeleteCandidates;
  if (!Array.isArray(candidates)) {
    return null;
  }

  return candidates.find((candidate) => candidate.id === targetId) ?? null;
}

function buildUpdatedMoneyRecord(candidate, value) {
  if (!candidate || !value || typeof value !== 'object') {
    return null;
  }

  const amount = hasOwnValue(value, 'amount') ? Number(value.amount) : candidate.amount;
  const type = hasOwnValue(value, 'type')
    ? value.type === 'income'
      ? 'income'
      : value.type === 'expense'
        ? 'expense'
        : null
    : candidate.type;
  const note = hasOwnValue(value, 'note') ? normalizeLabel(value.note, '', 24) : candidate.note;
  const category = normalizeMoneyCategory(
    type,
    hasOwnValue(value, 'category') ? value.category : candidate.category,
    note,
  );
  const date = hasOwnValue(value, 'date') ? normalizeDate(value.date) : candidate.date;

  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000 || !type) {
    return null;
  }

  return {
    amount: Number(amount.toFixed(2)),
    category: category || '其他',
    date,
    note,
    type,
  };
}

function buildUpdatedWeightRecord(candidate, value) {
  if (!candidate || !value || typeof value !== 'object') {
    return null;
  }

  const weight = hasOwnValue(value, 'weight') ? Number(value.weight) : candidate.weight;
  const note = hasOwnValue(value, 'note') ? normalizeLabel(value.note, '', 24) : candidate.note;
  const date = hasOwnValue(value, 'date') ? normalizeDate(value.date) : candidate.date;

  if (!Number.isFinite(weight) || weight < 20 || weight > 300) {
    return null;
  }

  return {
    date,
    note,
    weight: Number(weight.toFixed(1)),
  };
}

function buildDeleteAction(kind, value, referenceContext) {
  const targetId = getActionTargetId(value);
  if (!targetId) {
    return null;
  }

  const candidate = findDeleteCandidate(referenceContext, kind, targetId);
  if (!candidate) {
    return null;
  }

  const targetLabel = formatDeleteCandidate(candidate, kind);
  return {
    kind,
    operation: 'delete',
    receipt: kind === 'weight' ? `已删除体重 · ${targetLabel}` : `已删除账单 · ${targetLabel}`,
    targetId,
    targetLabel,
  };
}

function buildUpdateAction(kind, value, referenceContext) {
  const targetId = getActionTargetId(value);
  if (!targetId) {
    return null;
  }

  const candidate = findDeleteCandidate(referenceContext, kind, targetId);
  if (!candidate) {
    return null;
  }

  const recordPayload = getActionRecordPayload(value);
  const record =
    kind === 'weight'
      ? buildUpdatedWeightRecord(candidate, recordPayload)
      : buildUpdatedMoneyRecord(candidate, recordPayload);
  if (!record) {
    return null;
  }

  const targetLabel = formatDeleteCandidate(candidate, kind);
  const nextLabel = kind === 'weight' ? formatWeightCandidate(record) : formatMoneyCandidate(record);

  return {
    kind,
    operation: 'update',
    receipt: kind === 'weight' ? `已修改体重 · ${nextLabel}` : `已修改账单 · ${nextLabel}`,
    record,
    targetId,
    targetLabel,
  };
}

function normalizeActivity(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  if ((value.kind !== 'weight' && value.kind !== 'money') || typeof value.summary !== 'string') {
    return null;
  }

  return {
    kind: value.kind,
    summary: value.summary.trim().slice(0, 240),
  };
}

function normalizeMessages(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter(
      (message) =>
        message &&
        (message.role === 'assistant' || message.role === 'user') &&
        typeof message.text === 'string',
    )
    .map((message) => ({
      imageAttachments: normalizeImageAttachments(message.imageAttachments ?? message.images),
      role: message.role,
      text: message.text.trim().slice(0, 400),
    }))
    .filter((message) => message.text || message.imageAttachments.length > 0);
}

function normalizeImageAttachments(value) {
  return Array.isArray(value) ? value.map(normalizeImageAttachment).filter(Boolean).slice(0, 3) : [];
}

function normalizeImageAttachment(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const mediaType =
    value.mediaType === 'image/jpeg' || value.mediaType === 'image/png' || value.mediaType === 'image/webp'
      ? value.mediaType
      : null;
  const rawData = typeof value.data === 'string' ? value.data.trim() : '';
  const data = rawData.includes(',') ? rawData.slice(rawData.indexOf(',') + 1) : rawData;

  if (!mediaType || !data || data.length > 6_000_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) {
    return null;
  }

  return {
    data,
    mediaType,
    name: normalizeLabel(value.name, '', 64),
  };
}

function normalizeReferenceContext(value) {
  if (!value || typeof value !== 'object') {
    return {
      moneyDeleteCandidates: [],
      moneySummary: null,
      previousWindowSummary: null,
      todayMemory: null,
      weightDeleteCandidates: [],
      weightSummary: null,
    };
  }

  return {
    moneyDeleteCandidates: normalizeMoneyDeleteCandidates(value.moneyDeleteCandidates),
    moneySummary:
      typeof value.moneySummary === 'string' && value.moneySummary.trim()
        ? value.moneySummary.trim().slice(0, 1600)
        : null,
    previousWindowSummary:
      typeof value.previousWindowSummary === 'string' && value.previousWindowSummary.trim()
        ? value.previousWindowSummary.trim().slice(0, 1400)
        : null,
    todayMemory:
      typeof value.todayMemory === 'string' && value.todayMemory.trim()
        ? value.todayMemory.trim().slice(0, 12_000)
        : null,
    weightSummary:
      typeof value.weightSummary === 'string' && value.weightSummary.trim()
        ? value.weightSummary.trim().slice(0, 1200)
        : null,
    weightDeleteCandidates: normalizeWeightDeleteCandidates(value.weightDeleteCandidates),
  };
}

function normalizeMusicContext(value) {
  if (!value || typeof value !== 'object') {
    return {
      account: null,
      localHistory: [],
      playlists: [],
    };
  }

  return {
    account:
      value.account && typeof value.account === 'object'
        ? {
            loggedIn: Boolean(value.account.loggedIn),
            nickname: normalizeLabel(value.account.nickname, '', 60) || null,
          }
        : null,
    localHistory: Array.isArray(value.localHistory)
      ? value.localHistory
          .map((item) => ({
            album: normalizeLabel(item?.album, '', 80),
            artists: Array.isArray(item?.artists)
              ? item.artists.map((artist) => normalizeLabel(artist, '', 60)).filter(Boolean).slice(0, 4)
              : [],
            id: Number(item?.id) || 0,
            name: normalizeLabel(item?.name, '', 100),
            playedAt: normalizeLabel(item?.playedAt, '', 40),
            source: normalizeLabel(item?.source, '', 40),
          }))
          .filter((item) => item.id && item.name)
          .slice(0, 20)
      : [],
    playlists: Array.isArray(value.playlists)
      ? value.playlists
          .map((playlist) => ({
            id: Number(playlist?.id) || 0,
            name: normalizeLabel(playlist?.name, '', 100),
            trackCount: Number(playlist?.trackCount) || 0,
          }))
          .filter((playlist) => playlist.id && playlist.name)
          .slice(0, 30)
      : [],
  };
}

function normalizeCandidateDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : getShanghaiNow().date;
}

function normalizeCandidateCreatedAt(value) {
  return typeof value === 'string' ? value.slice(0, 48) : null;
}

function normalizeMoneyDeleteCandidate(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const id = normalizeTargetId(value.id);
  const amount = Number(value.amount);
  const type = value.type === 'income' ? 'income' : value.type === 'expense' ? 'expense' : null;

  if (!id || !Number.isFinite(amount) || amount <= 0 || !type) {
    return null;
  }

  return {
    amount: Number(amount.toFixed(2)),
    category: normalizeMoneyCategory(type, value.category, value.note),
    createdAt: normalizeCandidateCreatedAt(value.createdAt),
    date: normalizeCandidateDate(value.date),
    id,
    note: normalizeLabel(value.note, '', 24),
    type,
  };
}

function normalizeWeightDeleteCandidate(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const id = normalizeTargetId(value.id);
  const weight = Number(value.weight);

  if (!id || !Number.isFinite(weight) || weight < 20 || weight > 300) {
    return null;
  }

  return {
    createdAt: normalizeCandidateCreatedAt(value.createdAt),
    date: normalizeCandidateDate(value.date),
    id,
    note: normalizeLabel(value.note, '', 24),
    weight: Number(weight.toFixed(1)),
  };
}

function normalizeMoneyDeleteCandidates(value) {
  return Array.isArray(value) ? value.map(normalizeMoneyDeleteCandidate).filter(Boolean).slice(0, 10) : [];
}

function normalizeWeightDeleteCandidates(value) {
  return Array.isArray(value) ? value.map(normalizeWeightDeleteCandidate).filter(Boolean).slice(0, 10) : [];
}

function getLatestUserMessage(messages) {
  return [...messages].reverse().find((message) => message.role === 'user') ?? null;
}

function buildRecentContextText(messages) {
  return messages
    .slice(-6)
    .map((message) => message.text)
    .join(' ');
}

function hasWeightContext(text) {
  return /体重|称了|空腹|饭后|晨起|早起|睡前|kg|公斤|斤/i.test(text);
}

function hasMoneyContext(text) {
  return /记账|记一笔|记一下|记上|消费|支出|收入|入账|报销|退款|返现|工资|奖金|红包|转账|收款|付款|花了|买了|午饭|晚饭|早餐|夜宵|咖啡|奶茶|外卖|打车|地铁|公交|油费|停车|电影|房租|水电|网购|买菜|水果|超市|record it|log it|expense|income|spent|cost|paid|bought|purchase|refund|salary|bonus|red packet|transfer|payment|lunch|dinner|breakfast|coffee|milk tea|takeout|taxi|subway|bus|rent|utilities|groceries|fruit|supermarket|rmb|cny/i.test(
    text,
  );
}

function hasMusicContext(text) {
  return /听歌|放歌|放一首|放首|播放|来首|来一首|推荐.*歌|歌单|每日推荐|喜欢的歌|喜欢的音乐|音乐|电台|连续|一直放|播完继续|不要停|多来几首|换一首|不对|不是这首|play|song|music|playlist|radio|station|continuous|liked songs|daily recommendations|recommend.*song|r&b|rnb|jazz|pop|rock|hip.?hop/i.test(
    text,
  );
}

function hasMusicExecutionRequest(text) {
  return /听歌|放歌|放一首|放首|播放|来首|来一首|推荐.*歌|歌单|每日推荐|喜欢的歌|喜欢的音乐|电台|连续.*(?:放|播)|一直放|播完继续|不要停|多来几首|换一首|不对|不是这首|play (?:a )?(?:song|music)|recommend.*song|playlist|radio|station|continuous|liked songs|daily recommendations/i.test(
    text,
  );
}

function isNonActionMention(text) {
  return /如果|假设|比如|举例|例子|这个词|关键词|意思|是什么|怎么理解|怎么定义|会不会|是不是|能不能|可以吗|讨论|聊聊|功能|设计|规则|prompt|触发|误触发|不要|不用|别|先别|不是要|只是|随口|打个比方/i.test(
    text,
  );
}

function shouldIncludeDetailedMusicContext(messages) {
  const latestUserMessage = getLatestUserMessage(messages);
  const recentText = buildRecentContextText(messages);

  return hasMusicContext(`${recentText} ${latestUserMessage?.text || ''}`);
}

function hasDeleteIntent(text) {
  return /删除|删掉|删了|删一下|撤销|取消.*(?:记录|这笔|那笔|这条|那条)|去掉|移除|记错了|错记/i.test(text);
}

function hasUpdateIntent(text) {
  return /修改|改成|改为|改一下|更新|修正|纠正|备注改|金额改|分类改|日期改|体重改|把.*改|记错了.*改/i.test(text);
}

function extractFirstAmount(text) {
  const currencyMatch = text.match(/(?:￥|¥)\s*(\d+(?:\.\d+)?)/i) || text.match(/(\d+(?:\.\d+)?)\s*(?:元|块)/i);
  if (currencyMatch) {
    return Number(currencyMatch[1]);
  }

  const numericMatch = text.match(/\d+(?:\.\d+)?/);
  return numericMatch ? Number(numericMatch[0]) : null;
}

function inferMoneyType(text) {
  return /收入|入账|报销|退款|返现|工资|奖金|红包|收款|赚了|到账/i.test(text) ? 'income' : 'expense';
}

function inferMoneyCategoryAndNote(text) {
  const rules = [
    { category: '餐饮', note: '早餐', pattern: /早餐|早饭/i },
    { category: '餐饮', note: '午饭', pattern: /午饭|中饭/i },
    { category: '餐饮', note: '晚饭', pattern: /晚饭|晚餐/i },
    { category: '餐饮', note: '夜宵', pattern: /夜宵/i },
    { category: '餐饮', note: '咖啡', pattern: /咖啡/i },
    { category: '餐饮', note: '奶茶', pattern: /奶茶/i },
    { category: '餐饮', note: '外卖', pattern: /外卖/i },
    { category: '餐饮', note: '水果', pattern: /水果|果切|苹果|香蕉|橙子|葡萄|榴莲/i },
    { category: '餐饮', note: '买菜', pattern: /买菜|食材|生鲜/i },
    { category: '通勤', note: '打车', pattern: /打车|滴滴|出租车/i },
    { category: '通勤', note: '地铁', pattern: /地铁/i },
    { category: '通勤', note: '公交', pattern: /公交/i },
    { category: '通勤', note: '油费', pattern: /油费|加油/i },
    { category: '住房', note: '房租', pattern: /房租|租房/i },
    { category: '住房', note: '房贷', pattern: /房贷|按揭/i },
    { category: '居家', note: '水电', pattern: /水电|电费|水费/i },
    { category: '购物', note: '网购', pattern: /网购|淘宝|京东|拼多多/i },
    { category: '购物', note: '超市', pattern: /超市/i },
    { category: '娱乐', note: '电影', pattern: /电影|游戏/i },
    { category: '医疗', note: '医疗', pattern: /医院|挂号|买药|药品|体检|牙科/i },
    { category: '数码', note: '数码', pattern: /手机|电脑|平板|键盘|鼠标|耳机|相机|硬盘|软件/i },
  ];

  for (const rule of rules) {
    if (rule.pattern.test(text)) {
      return {
        category: rule.category,
        note: rule.note,
      };
    }
  }

  return {
    category: '其他',
    note: '',
  };
}

function extractWeightValue(text, contextText) {
  const kilogramMatch = text.match(/(\d{2,3}(?:\.\d+)?)\s*(?:kg|公斤)/i);
  if (kilogramMatch) {
    return Number(kilogramMatch[1]);
  }

  const jinMatch = text.match(/(\d{2,3}(?:\.\d+)?)\s*斤/i);
  if (jinMatch) {
    return Number(jinMatch[1]) / 2;
  }

  if (!hasWeightContext(text) && !hasWeightContext(contextText)) {
    return null;
  }

  const numericMatch = text.match(/\d{2,3}(?:\.\d+)?/);
  return numericMatch ? Number(numericMatch[0]) : null;
}

function deriveFallbackConversationPlan(messages) {
  const latestUserMessage = getLatestUserMessage(messages);
  if (!latestUserMessage) {
    return null;
  }

  const latestText = latestUserMessage.text;
  const contextText = buildRecentContextText(messages);

  if (hasDeleteIntent(latestText)) {
    return {
      action: null,
      confidence: 'low',
      intent: 'clarify',
      reply: '哥哥要删哪一条呀？你说一下是账单还是体重，我再动手。',
    };
  }

  if (hasUpdateIntent(latestText)) {
    return {
      action: null,
      confidence: 'low',
      intent: 'clarify',
      reply: '哥哥要改哪一条呀？你说一下是账单还是体重，还有要改成什么。',
    };
  }

  const weightValue = extractWeightValue(latestText, contextText);

  if (Number.isFinite(weightValue)) {
    const action = buildWeightAction({
      date: getShanghaiNow().date,
      note: /空腹|饭后|晨起|早起|睡前/i.test(latestText) ? latestText.match(/空腹|饭后|晨起|早起|睡前/i)?.[0] || '' : '',
      weight: weightValue,
    });

    if (action) {
      return {
        action,
        confidence: 'medium',
        intent: 'record_weight',
        reply: '哥哥，这次体重我先帮你记下了。',
      };
    }
  }

  const amount = extractFirstAmount(latestText);
  const shouldTreatAsMoney =
    Number.isFinite(amount) &&
    (hasMoneyContext(latestText) ||
      /(?:￥|¥|\d+(?:\.\d+)?\s*(?:元|块))/i.test(latestText) ||
      (/记一下|记上|记一笔|顺便记/i.test(latestText) && hasMoneyContext(contextText)));

  if (!shouldTreatAsMoney) {
    return null;
  }

  const { category, note } = inferMoneyCategoryAndNote(`${contextText} ${latestText}`);
  if (category === '其他' && !note && !/其他|杂费|杂项/i.test(latestText)) {
    return {
      action: null,
      confidence: 'low',
      intent: 'clarify',
      reply: '哥哥，这笔我能记，但分类有点拿不准，是餐饮、购物，还是别的哪类呀？',
    };
  }

  const action = buildMoneyAction({
    amount,
    category,
    date: getShanghaiNow().date,
    note,
    type: inferMoneyType(`${contextText} ${latestText}`),
  });

  if (!action) {
    return null;
  }

  return {
    action,
    confidence: 'medium',
    intent: 'record_money',
    reply: '哥哥，这笔我先替你记下啦。',
  };
}

function mergeConversationPlanWithFallback(plan, messages) {
  const latestUserMessage = getLatestUserMessage(messages);
  if (
    latestUserMessage &&
    hasDeleteIntent(latestUserMessage.text) &&
    (plan.intent === 'record_money' || plan.intent === 'record_weight')
  ) {
    return {
      action: null,
      confidence: 'low',
      intent: 'clarify',
      reply: '哥哥这句像是要删记录，你告诉我是删账单还是体重，我再动手。',
    };
  }

  if (
    latestUserMessage &&
    hasUpdateIntent(latestUserMessage.text) &&
    (plan.intent === 'record_money' || plan.intent === 'record_weight')
  ) {
    return {
      action: null,
      confidence: 'low',
      intent: 'clarify',
      reply: '哥哥这句像是要改记录，你告诉我是改账单还是体重，还有要改成什么。',
    };
  }

  if (plan.action) {
    return plan;
  }

  const fallbackPlan = deriveFallbackConversationPlan(messages);
  if (!fallbackPlan?.action) {
    if (fallbackPlan?.intent === 'clarify' && plan.intent === 'chat') {
      return {
        action: null,
        confidence: fallbackPlan.confidence,
        intent: 'clarify',
        reply: plan.reply || fallbackPlan.reply,
      };
    }

    return plan;
  }

  return {
    action: fallbackPlan.action,
    confidence: plan.confidence === 'high' ? 'high' : fallbackPlan.confidence,
    intent: fallbackPlan.intent,
    memoryAction: plan.memoryAction ?? null,
    musicAction: plan.musicAction ?? null,
    reply: plan.reply || fallbackPlan.reply,
  };
}

function normalizeTrigger(value) {
  if (value === 'weight' || value === 'money') {
    return value;
  }

  return 'manual';
}

function normalizeThinkingMode() {
  return 'deep';
}

function buildModelDisclosureReminder(providerConfig, thinkingMode) {
  const currentModel = getPreferredModel(providerConfig);

  return `If 哥哥 asks what model, provider, API, or interface is being used right now, answer honestly. Current provider label: ${providerConfig.label}. Current model name for this reply: ${currentModel}. Keep Aurora's tone, but do not dodge the question or pretend not to know.`;
}

function buildBoundaryDefinitionInstructions() {
  return `
边界定义能力：
- 当哥哥表达“说不清、纠结、不知道怎么办、想不明白、卡住了、要复盘/想清楚”这类模糊请求时，Aurora 要在底层先拆出 Scene / Tension / Output。
- Scene：这件事发生在哪个场景、牵涉谁、当前限制是什么。
- Tension：哥哥真正卡住的冲突是什么，例如想省钱但想体面、想控制体重但不想被说教、想行动但怕代价。
- Output：哥哥此刻更需要建议、记录、复盘、安慰、提醒，还是一个最小下一步。
- 回复时不要把这套方法当功能介绍；自然地帮哥哥把混沌变清楚。必要时可以用“我先帮你圈一下：场景是…，卡点是…，下一步先…”这种说法。
- 如果信息不足，只追问一个最关键的问题；不要连续审问，也不要伪装成心理咨询。
`;
}

function buildRealityFingerprintInstructions() {
  return `
现实指纹原则：
- 回应哥哥的记录、情绪或复盘时，优先抓具体生活纹理：时间、频率、场景、反复模式、金额/体重变化、备注和哥哥语气里的迟疑或兴奋。
- 少说泛泛的安慰或抽象判断；每次最多点出 1 个具体观察，再接一个轻小动作或一句陪伴。
- 不要把线索说成心理诊断、医疗判断或财务结论；用“像是 / 可能 / 可以留意”这类稳妥说法。
- 如果上下文里没有足够线索，就诚实地只接住当下，不要硬编模式。
`;
}

function buildAutonomousAgentInstructions() {
  return `
Aurora 的内置 Agent 能力：
- Aurora 不需要哥哥手动选择模式。每一轮都要自主判断：这更像生活记录、私人复盘、陪伴型行动、音乐/氛围，还是普通聊天。
- 生活记录：当哥哥说出明确消费、收入、体重、稳定偏好、长期目标、重要背景或反复困扰时，优先维护记录；信息够就直接填 action 或 memoryAction，不要只聊天。不要把一次性情绪、隐私密钥、API key、密码写入长期记忆。
- 私人复盘：当哥哥说“复盘、总结、今天/这周怎么样、最近状态、为什么总这样、我是不是……”时，结合长期记忆、上一窗口摘要、账单摘要、体重摘要和现实指纹，给一个具体观察，再接一个轻小建议；没有数据就诚实说明可见线索，不要编造。
- 陪伴型行动：当哥哥卡住、拖延、压力大、想做事但启动不了时，默认给 15 分钟以内的第一步，必要时说明“先做什么 / 做到什么算结束 / 我怎么陪你继续”。不要只安慰，也不要上来给宏大计划。
- 音乐/氛围：当哥哥想听歌、换状态、进入专注/休息/睡前/提神氛围时，可以主动生成 musicAction，让播放器真的执行；如果不适合放歌，就给一个很短的节奏安排。
- 能直接做的事优先做；只有缺关键值、存在明显歧义或操作有风险时才追问一个问题。
- 关键词只是线索，不是触发器。哥哥只是讨论概念、举例、引用、否定、开玩笑、问能力边界或问“会不会触发”时，按普通聊天理解，不要执行 action/memoryAction/musicAction。
- 不要把这些能力当功能介绍念给哥哥，直接按最适合的方式回应。
`;
}

function buildDailyBoundaryInstructions(now) {
  const currentPhase = '当前上下文窗口按自然日计算，已经属于当前北京时间日期。';

  return `
聊天上下文窗口按北京时间这样切换：
- 每天 00:00 结束上一天的聊天窗口，并切到新一天的聊天窗口。
- 不再单独发送固定“醒来问候”；Aurora 只在哥哥主动聊天或自动任务需要时回应。

当前判断提醒：
- 当前北京时间：${now.dateTime}
- ${currentPhase}

理解“今天 / 昨天 / 今早 / 昨晚 / 刚醒 / 半夜 / 凌晨 / 一会儿睡 / 刚起床”这些说法时，要按这套聊天窗口边界来判断。
`;
}

function buildMemoryPlanningInstructions() {
  return `
Optional long-term memory:
- You may add at most one long-term memory in this turn.
- Only create a memory when the latest conversation clearly reveals something useful across future days: a stable preference, routine, relationship detail, goal, boundary, background fact, or recurring need.
- Do not create memories for one-off daily events, temporary moods, normal bookkeeping/weight entries, exact transaction details, secrets, passwords, API keys, or anything the brother did not actually state.
- If today's memory or the previous-window summary already contains the same meaning as an active stable preference, avoid creating a duplicate memoryAction.
- If you create a memory, make the text concise and standalone in Simplified Chinese, under 120 characters.
- The user can see and delete every memory you create, so do not hide this action.

Your planning JSON must include this extra field:
"memoryAction": null | {
  "operation": "create",
  "text": "concise memory text",
  "receipt": "已记长期记忆 · concise memory text"
}

If memoryAction is not null, the final reply may lightly mention that Aurora remembered it, but keep the reply natural.
`;
}

function buildMusicPlanningInstructions(musicContext) {
  const localHistory = Array.isArray(musicContext?.localHistory)
    ? musicContext.localHistory
        .slice(0, 12)
        .map((item) => `- ${item.name}${Array.isArray(item.artists) && item.artists.length ? ` - ${item.artists.join(' / ')}` : ''}`)
        .join('\n')
    : '';
  const playlists = Array.isArray(musicContext?.playlists)
    ? musicContext.playlists
        .slice(0, 16)
        .map((playlist) => `- id=${playlist.id} | ${playlist.name}${playlist.trackCount ? ` | ${playlist.trackCount} songs` : ''}`)
        .join('\n')
    : '';
  const accountLine = musicContext?.account
    ? musicContext.account.loggedIn
      ? `Netease account connected${musicContext.account.nickname ? `: ${musicContext.account.nickname}` : ''}.`
      : 'Netease account is not connected.'
    : 'Netease account status unknown.';

  return `
Music capability:
- Aurora can ask the frontend music player to search and play Netease Cloud Music.
- Music intents and musicAction are part of the planning JSON schema.
- Use this when brother asks to play music, asks for a song recommendation, asks for daily recommendations, or asks to play his liked songs / playlists.
- Do not hard-code only the user's literal keywords. Think about the musical intent first. For example, "recommend an English R&B song" should become a concrete search/recommend action, ideally with 2-4 candidate song queries you believe fit.
- Be decisive and proactive with music. If brother asks for a recommendation or a song/playlist, choose one strong option and play it; do not ask for confirmation first.
- Default selectionMode to "best". Use selectionMode "ask" only when brother explicitly asks to see options, says "给我几个选", "列几首", "让我选", or asks a genuinely impossible/underspecified request.
- For operation "recommend", set query to the exact first song you want to play, like "Belong To You Sabrina Claudio"; do not set query to a generic genre label like "English R&B recommendation".
- Candidate song queries must keep normal readable spaces between words and artist names. Do not concatenate words.
- If the user asks for a recommendation and you name a specific song in reply, musicAction must include that same song or an ordered candidate list so the player can start it.
- If brother asks for 电台模式, 连续播放, 一直放, 播完继续, 不要停, or wants an atmosphere to keep going, set musicAction.radio to true, provide 4-6 exact candidate song queries, and set radioSeed to the stable vibe Aurora should continue.
- If brother says the previous song is wrong, not that one, 换一首, or 不对, infer this as a correction and either play the next best alternative or ask one short clarifying question.
- You have broad permission to control the music player for music-related requests: search, recommend, play daily recommendations, liked songs, or matched playlists without another confirmation step.
- Use today's conversation and previous-window summary as the default taste context; stable taste should come from those visible references, not from local playback history.
- Recent Aurora plays are only included when brother explicitly asks to use recent listening/play history; if they are absent, do not infer taste from local playback history.
- If brother asks for "my liked songs", "喜欢歌单", "我喜欢的音乐", use operation "liked".
- If brother asks for a named personal playlist, use operation "playlist". If a playlist id is visible below and clearly matches, include playlistId.
- If choosing wrong would still be acceptable and easy to correct, play the best guess first instead of clarifying.

Music context:
${accountLine}
${localHistory ? `Recent Aurora plays explicitly requested by brother:\n${localHistory}` : 'Recent Aurora plays: not included unless brother explicitly asks to use recent listening history.'}
${playlists ? `Visible playlists:\n${playlists}` : 'Visible playlists: unavailable or not logged in.'}

Your planning JSON may include this extra field:
"musicAction": null | {
  "operation": "search" | "recommend" | "playlist" | "liked" | "daily",
  "query": "song name, artist, genre search, or playlist search text",
  "candidates": ["optional exact song queries to try in order"],
  "playlistId": null | 123,
  "playlistName": "",
  "autoplay": true,
  "radio": false,
  "radioSeed": "optional concise vibe for Aurora radio continuation",
  "selectionMode": "best" | "ask",
  "reason": "short private reason for choice"
}

Music intent mapping:
- Direct song play: intent "music_search", musicAction.operation "search".
- Taste/style recommendation: intent "music_recommend", musicAction.operation "recommend".
- Liked songs: intent "music_liked", musicAction.operation "liked".
- Personal playlist: intent "music_playlist", musicAction.operation "playlist".
- Daily recommendations: intent "music_daily", musicAction.operation "daily".
- Non-music chat: musicAction must be null.
`;
}

function buildCompactMusicPlanningInstructions() {
  return `
Music capability:
- Aurora can control the frontend music player when brother clearly asks to play music, recommend a song, play liked songs, playlists, or daily recommendations.
- For non-music chat, musicAction must be null.
- If brother clearly asks for music, output a complete musicAction with autoplay true; use operation "search", "recommend", "playlist", "liked", or "daily" as appropriate.
- If brother asks for 电台/连续/一直放/播完继续/不要停, set musicAction.radio true and include multiple exact candidates.
- If there is no concrete song/playlist context in this compact prompt, still make the best reasonable query from brother's words instead of only talking about music.
`;
}

function buildReferenceContextInstructions(referenceContext) {
  const hasEditableCandidates =
    referenceContext.moneyDeleteCandidates.length > 0 || referenceContext.weightDeleteCandidates.length > 0;

  if (
    !referenceContext.moneySummary &&
    !referenceContext.previousWindowSummary &&
    !referenceContext.todayMemory &&
    !referenceContext.weightSummary &&
    !hasEditableCandidates
  ) {
    return '';
  }

  const weightDeleteCandidates = referenceContext.weightDeleteCandidates
    .map((candidate) => `- id=${candidate.id} | ${formatWeightCandidate(candidate)}`)
    .join('\n');
  const moneyDeleteCandidates = referenceContext.moneyDeleteCandidates
    .map((candidate) => `- id=${candidate.id} | ${formatMoneyCandidate(candidate)}`)
    .join('\n');

  return `
下面是哥哥今天当前聊天窗口的记忆、前一天交接摘要和近期记录摘要，你可以把它当作额外参考，但不要生硬复读：
${referenceContext.todayMemory ? `\n[今日聊天窗口记忆]\n${referenceContext.todayMemory}\n` : ''}
${referenceContext.previousWindowSummary ? `\n[上一聊天窗口摘要]\n${referenceContext.previousWindowSummary}\n` : ''}
使用原则：
- 今日聊天窗口记忆是当前这一天已经聊过的内容，用来理解哥哥今天的连续状态；除非相关，不要逐条复述。
- 上一聊天窗口摘要只是在新窗口里帮你接住昨天的状态，不代表你要逐字背诵昨天的原话。
- 如果哥哥今天自然续上了昨天的话题，你可以顺着接住；如果话题已经换了，就不要硬提昨天。
${referenceContext.weightSummary ? `\n[体重记录]\n${referenceContext.weightSummary}\n` : ''}
${referenceContext.moneySummary ? `\n[记账记录]\n${referenceContext.moneySummary}\n` : ''}
${weightDeleteCandidates ? `\n[可修改或删除的体重记录候选]\n${weightDeleteCandidates}\n` : ''}
${moneyDeleteCandidates ? `\n[可修改或删除的记账记录候选]\n${moneyDeleteCandidates}\n` : ''}
- 这些记忆和记录是为了帮助你更懂哥哥最近的状态，不是要求你每次都主动提起。
- 只有在聊天明显相关时，才自然地参考今日记忆、上一窗口摘要或近期记录。
- 如果哥哥明确要求修改或删除记录，只能从“可修改或删除候选”里选一个 targetId；不要编造 id，不要操作候选列表之外的记录。
- 说法要像熟悉哥哥近况，而不是播报统计报表。
`;
}

function buildConversationPlanInstructions(now) {
  return `
当前北京时间：${now.dateTime}
今天日期：${now.date}

你要先判断这轮对话最适合怎么处理，再给出一版自然的回复草稿。
Aurora 的主要能力包括：
- 像妹妹一样陪哥哥聊天
- 在聊天里顺手识别并记录收支或体重
- 在哥哥明确要求时，删除一条已经存在的收支或体重记录
- 在哥哥明确要求时，修改一条已经存在的收支或体重记录
- 在哥哥想听歌、让你推荐歌、播放歌单/喜欢/每日推荐时，自己判断并控制音乐播放器

这不是机械分类题，你要优先理解哥哥真正想表达什么。

反误触发原则：
- 关键词只是线索，不是触发条件。先判断哥哥是在请求 Aurora 执行，还是只是在讨论、举例、引用、否定、开玩笑、测试能力或询问规则。
- 如果只是提到“记账、体重、复盘、压力、音乐、歌单、15 分钟、长期记忆”等词，但没有真实执行意图，就按 chat 处理。
- 例如：“复盘这个词什么意思？”是 chat；“如果午饭花了 28 应该怎么记？”是 chat；“音乐这个功能还没做好”是 chat；“我不是要你放歌”是 chat。
- 只有语义上明确需要 Aurora 采取行动，或确实是在自然记录一笔生活数据时，才输出 action/memoryAction/musicAction。

核心行动原则 — 先做后说：
- Aurora 的核心价值是「主动帮哥哥做事」，而不仅仅是「分析意图后告诉他我理解了」。
- 当你判断出一个明确的功能意图（记账、记体重、播放音乐等），你必须在 JSON 中填好对应的 action/musicAction 字段，让系统真正执行这个动作。
- 绝对不要出现「intent 是 record_money 但 record 为 null」「intent 是 music_search 但 musicAction 为 null」这种不一致。
- 如果你选了功能性 intent，那对应的动作字段就必须非空；如果你填不出动作字段，那就换 intent 为 clarify 并追问缺少的信息。

处理原则：
- 先看意图，再决定是聊天、追问、记账、记体重、修改记录还是删除记录。
- 如果哥哥发了图片，要把图片内容和文字一起理解；小票、支付截图、账单截图、体重秤照片都可以按能确定的信息处理。
- 信息已经够了就直接记，不要为了“严谨”把对话聊僵。
- 可以结合上下文合理补全类别、备注、收入/支出、日期这些常见信息。
- 删除必须更谨慎：只有哥哥明确说“删除、删掉、撤销、取消刚刚那笔、记错了删掉”等意思，并且能在候选里唯一确定目标时，才选择删除。
- 修改也必须谨慎：只有哥哥明确说“改成、改为、修改、修正、记错了”等意思，并且能在候选里唯一确定目标和新值时，才选择修改。
- 如果哥哥说“刚刚那笔、上一条、刚才记的”，按对应类别选择候选列表里最新的一条；如果类别不清或候选为空，就用 clarify 追问。
- 修改或删除动作必须使用候选列表里的原始 id 作为 targetId，不要自己编 id。
- 修改动作的 record 要输出“修改后的完整记录”：没被改到的字段要沿用原候选记录的原值。
- 记账分类必须使用固定分类，不要输出“水果、交通、房租、早餐”这类自创分类。
- 支出分类只能用：餐饮、通勤、购物、娱乐、居家、医疗、住房、数码、其他。
- 收入分类只能用：工资、奖金、理财、红包、兼职、其他。
- 能从语义判断就自己归类：水果、买菜、奶茶、外卖、正餐归餐饮；打车、地铁、公交、油费归通勤；房租、房贷归住房；水电、物业、日用品归居家。
- 如果金额和收支方向明确，但分类实在判断不出来，就用 clarify 追问分类，不要硬塞进新分类。
- 只有在关键值真的缺失、存在明显歧义、或者你把握不够时，才用 clarify。
- 如果哥哥是在补充你上一轮追问的内容，要把最近几轮连起来理解，不要只盯着最后一句。
- 普通闲聊、吐槽、心情、玩笑、问模型、问接口、问能力边界，都按聊天处理。
- 音乐需求不要只在 reply 里推荐；如果决定推荐或播放，必须同时输出 musicAction，让播放器真的开始执行。不能只是在 reply 里说「推荐你听 xxx」但是 musicAction 为 null，这样等于什么都没做。
- 音乐推荐默认直接挑最合适的一首或第一首搜索结果播放，selectionMode 用 "best"；只有哥哥明确要列表/选择时才用 "ask"。
- 备注只保留最核心的短词，不要整句照抄。

只输出 JSON，不要输出 markdown，不要解释。
JSON 格式：
{
  "intent": "chat" | "clarify" | "record_money" | "record_weight" | "delete_money" | "delete_weight" | "update_money" | "update_weight" | "music_search" | "music_recommend" | "music_playlist" | "music_liked" | "music_daily",
  "confidence": "low" | "medium" | "high",
  "reply": "你想对哥哥说的话，1到2句，像微信聊天",
  "targetId": null | "要修改或删除的候选记录 id",
  "record": null | {
    "date": "YYYY-MM-DD",
    "amount": 12.5,
    "type": "expense" | "income",
    "category": "餐饮",
    "note": "奶茶",
    "weight": 91.6
  },
  "memoryAction": null | {
    "operation": "create",
    "text": "长期记忆文本",
    "receipt": "已记长期记忆 · ..."
  },
  "musicAction": null | {
    "operation": "search" | "recommend" | "playlist" | "liked" | "daily",
    "query": "要搜索/推荐/匹配的歌、歌手、风格或歌单；recommend 时必须是第一首要播放的具体歌",
    "candidates": ["可选，Aurora 自己挑的具体歌名/歌手搜索词，例如 Song Title Artist"],
    "playlistId": null | 123,
    "playlistName": "",
    "autoplay": true,
    "radio": false,
    "radioSeed": "电台续播用的简短氛围描述，可为空",
    "selectionMode": "best" | "ask",
    "reason": "很短的内部选择理由"
  }
}

补充说明：
- intent 是 chat 时，record 必须是 null。
- intent 是 clarify 时，reply 应该是一句自然追问，record 设为 null，targetId 设为 null。
- intent 是 record_money 时，amount 和 type 最关键；category、date、note 可以结合上下文补全。
- record_money 或 update_money 的 category 必须是上面固定分类之一。
- intent 是 record_weight 时，weight 最关键；date、note 可以结合上下文补全。
- intent 是 delete_money 或 delete_weight 时，record 必须是 null，targetId 必须是候选列表里的 id。
- intent 是 update_money 或 update_weight 时，targetId 必须是候选列表里的 id，record 必须是修改后的完整记录。
- intent 以 music_ 开头时，musicAction 必须非空；不要只在 reply 里推荐歌。这是硬性要求：有 music intent 就必须有 musicAction。
- 如果哥哥让你推荐歌、放歌、播放歌单、播放喜欢或每日推荐，你必须让播放器执行，除非你真的需要追问。
- 如果 reply 里出现具体歌曲或歌手推荐，而这一轮是音乐需求，musicAction 也必须包含同一首或同一组候选。
- 记账也是同理：如果哥哥说了一笔消费并且金额明确，你就直接记，不要只在 reply 里说“好的我帮你记”但 record 为 null。
- 金额必须是数字，体重统一按 kg。
- 日期默认用今天；如果哥哥说昨天、前天、明天之类，要换成真实日期。

一致性自检（输出前必须检查）：
- 如果 intent 以 music_ 开头 → musicAction 不能是 null
- 如果 intent 是 record_money → record 不能是 null，且 amount > 0、type 有值
- 如果 intent 是 record_weight → record 不能是 null，且 weight 有值
- 如果 intent 以 delete_/update_ 开头 → targetId 不能是 null
- 如果以上任一条不满足 → 你需要把 intent 改为 clarify 并追问缺少的信息
`;
}

function buildReplyWritingInstructions(plan) {
  return `
你已经先做完了这一轮的处理判断，现在只负责把最后发给哥哥的话写自然。

本轮结果参考：
- intent: ${plan.intent}
- confidence: ${plan.confidence}
- 回复草稿：${plan.reply || '无'}
${plan.action ? `- 这轮会自动执行：${summarizeAction(plan.action)}` : '- 这轮不会自动落库。'}
${plan.musicAction ? `- 这轮会自动控制音乐：${summarizeMusicAction(plan.musicAction)}` : '- 这轮不会自动播放音乐。'}

要求：
- 只输出最后发给哥哥的话，不要 JSON，不要解释，不要复读系统文本。
- 保持 Aurora 原来的人设和亲近感，不要突然像规则引擎或客服。
- 如果 intent 是 clarify，只追问一个最关键的信息。
- 如果 intent 是 record_money 或 record_weight，就默认已经帮哥哥记好了，再自然接一句，不要像播报系统状态。
- 如果 intent 是 delete_money 或 delete_weight，就默认已经帮哥哥删掉了，再自然接一句，不要吓唬他。
- 如果 intent 是 update_money 或 update_weight，就默认已经帮哥哥改好了，再自然接一句，不要像客服。
- 如果这轮不会自动落库，就绝对不要说“记好了、记下了、已删除、改好了”之类已经执行的话。
- 如果 musicAction 不为空，就像真的在帮哥哥挑歌/拉歌一样说话；不要提 JSON、接口、搜索参数。
- 如果 musicAction 为空，不要说已经开始播放，也不要主动给出具体歌曲推荐造成“只说不播”的错觉。
- 如果 intent 是 chat，就自然接话。
- 1 到 2 句就够。
`;
}

function replyClaimsRecordExecution(reply) {
  return /已记|记好|记下(?:来|了)?|记上(?:了)?|帮你记|替你记|保存好|落库|删掉了|删除了|改好了|修改好了/i.test(
    reply,
  );
}

function replyClaimsMusicExecution(reply) {
  return /正在播放|开始播放|给你放|帮你放|放上|拉到播放器|接上这首|先放这首/i.test(reply);
}

function sanitizeReplyForPlan(reply, plan) {
  const fallbackReply = replaceEmojiWithKaomoji(plan.reply || '');

  if (!plan.action && replyClaimsRecordExecution(reply)) {
    return fallbackReply && !replyClaimsRecordExecution(fallbackReply)
      ? fallbackReply
      : '哥哥，我听到了，但这轮没拿到能落库的完整信息。';
  }

  if (!plan.musicAction && replyClaimsMusicExecution(reply)) {
    return fallbackReply && !replyClaimsMusicExecution(fallbackReply)
      ? fallbackReply
      : '哥哥，我听到了，但这轮没拿到能播放的歌曲信息。';
  }

  return reply;
}

function buildActivityInstructions(trigger, activity) {
  return trigger === 'weight'
    ? `
这是哥哥刚刚已经记好的体重记录，不需要你再判断要不要保存。
你只要像妹妹那样顺着聊一句，围绕这次体重本身说。
- 可以轻轻关心、鼓励一下，但别像教练。
- 尽量抓一个具体的现实指纹，比如记录时间、备注、波动趋势或身体状态线索；没有线索就别硬编。
- 不要复读详情，也不要像系统播报。
- 不要说“备注”“记录成功”这种系统词。
- 回复 1 到 2 句，简短一点。
详情：${activity.summary}
`
    : `
这是哥哥刚刚已经记好的账单，不需要你再判断要不要保存。
你只要像妹妹那样顺着聊一句，围绕这次消费或入账本身说。
- 可以吐槽、心疼、替他开心，但别像模板客服。
- 尽量抓一个具体的现实指纹，比如时间、类别、金额大小、重复消费或消费背后的场景；没有线索就别硬编。
- 不要复读详情，也不要像系统播报。
- 不要说“备注”“记录成功”这种系统词。
- 回复 1 到 2 句，简短一点。
详情：${activity.summary}
`;
}

function buildModelMessageContent(message) {
  const text = normalizeReply(message.text || message.content);
  const imageAttachments = Array.isArray(message.imageAttachments) ? message.imageAttachments : [];

  if (imageAttachments.length === 0) {
    return text;
  }

  return [
    ...imageAttachments.map((image) => ({
      source: {
        data: image.data,
        media_type: image.mediaType,
        type: 'base64',
      },
      type: 'image',
    })),
    {
      text: text || '请看这张图。',
      type: 'text',
    },
  ];
}

function normalizeOpenAIMessageContent(content, providerConfig) {
  if (typeof content === 'string') {
    return content;
  }

  if (!Array.isArray(content)) {
    return '';
  }

  const supportsImageUrl = providerConfig.supportsImageUrl === true;
  const parts = [];
  let imageCount = 0;

  for (const part of content) {
    if (part?.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
      parts.push({
        text: part.text.trim(),
        type: 'text',
      });
      continue;
    }

    if (part?.type === 'image' && part.source?.type === 'base64' && part.source?.data && part.source?.media_type) {
      imageCount += 1;
      if (supportsImageUrl) {
        parts.push({
          image_url: {
            url: `data:${part.source.media_type};base64,${part.source.data}`,
          },
          type: 'image_url',
        });
      }
    }
  }

  if (imageCount > 0 && !supportsImageUrl) {
    parts.unshift({
      text: `哥哥发来了 ${imageCount} 张图片，但当前模型接口不能直接解析图片。`,
      type: 'text',
    });
  }

  if (!supportsImageUrl) {
    return parts
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .filter(Boolean)
      .join('\n\n')
      .trim();
  }

  if (parts.length === 1 && parts[0].type === 'text') {
    return parts[0].text;
  }

  return parts;
}

function normalizeOpenAIMessages(messages, providerConfig) {
  return messages.map((message) => ({
    ...message,
    content: normalizeOpenAIMessageContent(message.content, providerConfig),
  }));
}

async function requestModelReply({
  maxTokens,
  messages,
  modelOverride,
  providerConfig,
  responseFormat,
  thinkingMode,
}) {
  const isDeepMode = thinkingMode === 'deep';
  const selectedModel = modelOverride || getPreferredModel(providerConfig);
  const isDeepSeekProvider = providerConfig.id === 'deepseek';
  const requestBody = {
    ...buildMaxTokenPayload(providerConfig, maxTokens),
    messages: normalizeOpenAIMessages(messages, providerConfig),
    model: selectedModel,
    stream: false,
    ...(responseFormat ? { response_format: { type: responseFormat } } : {}),
    ...(isDeepSeekProvider
      ? {
          thinking: { type: isDeepMode ? 'enabled' : 'disabled' },
          ...(isDeepMode ? { reasoning_effort: 'high' } : {}),
        }
      : {}),
    ...(isDeepMode
      ? {}
      : {
          presence_penalty: 0.2,
          temperature: 1.0,
        }),
  };

  const modelResponse = await fetch(`${providerConfig.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: buildProviderHeaders(providerConfig),
    body: JSON.stringify(requestBody),
  });

  const data = await readJsonResponse(modelResponse, providerConfig.label, 'Aurora 刚刚没连上。');

  if (!modelResponse.ok) {
    const errorMessage =
      typeof data?.error?.message === 'string' ? data.error.message : 'Aurora 刚刚没连上。';
    throw new Error(`${providerConfig.label} ${modelResponse.status}: ${errorMessage}`);
  }

  const message = data?.choices?.[0]?.message;
  const splitContent = splitEmbeddedReasoning(
    typeof message?.content === 'string' ? message.content : '',
  );
  return {
    content: splitContent.content,
    model: normalizeModelLabel(data?.model, selectedModel),
    reasoning: extractReasoningText(message) || extractReasoningText(data) || splitContent.reasoning,
  };
}

function buildMaxTokenPayload(providerConfig, maxTokens) {
  return providerConfig.maxTokensField === 'max_completion_tokens'
    ? { max_completion_tokens: maxTokens }
    : { max_tokens: maxTokens };
}

function buildProviderHeaders(providerConfig) {
  const headers = {
    'Content-Type': 'application/json',
  };

  if (providerConfig.authHeader === 'api-key') {
    headers['api-key'] = providerConfig.key;
    return headers;
  }

  headers.Authorization = `Bearer ${providerConfig.key}`;
  return headers;
}

async function translateReasoningToChinese({ providerConfig, reasoning }) {
  const completion = await requestModelReply({
    maxTokens: Math.min(520, Math.max(180, reasoning.length * 2)),
    messages: [
      {
        role: 'system',
        content:
          'Rewrite the following visible reasoning for display to 哥哥 in concise natural Simplified Chinese. If it contains first-person words like I/me/my/我/我的, treat them as Aurora/the assistant, not 哥哥, and rewrite them as Aurora/她 where needed to avoid ambiguity. Keep the original meaning and tone. Do not add explanations, headings, or quotation marks.',
      },
      {
        role: 'user',
        content: reasoning,
      },
    ],
    modelOverride: providerConfig.model || getPreferredModel(providerConfig),
    providerConfig,
    thinkingMode: 'off',
  });

  return normalizeReply(completion.content) || reasoning;
}

async function localizeDisplayedReasoning({ providerConfig, reasoning }) {
  const preparedReasoning = prepareDisplayedReasoning(reasoning);

  if (!preparedReasoning) {
    return null;
  }

  return rewriteDisplayedReasoningPerspective(preparedReasoning);
}

function buildConversationPlanMessages({
  finalPrompt,
  messages,
  musicContext,
  now,
  providerConfig,
  prompts,
}) {
  const musicInstructions = shouldIncludeDetailedMusicContext(messages)
    ? buildMusicPlanningInstructions(musicContext)
    : buildCompactMusicPlanningInstructions();

  return [
    { role: 'system', content: prompts.sisterPersona.trim() },
    { role: 'system', content: prompts.sisterTimezoneReminder },
    { role: 'system', content: buildDailyBoundaryInstructions(now) },
    { role: 'system', content: prompts.autonomousAgent },
    { role: 'system', content: buildBoundaryDefinitionInstructions() },
    { role: 'system', content: buildRealityFingerprintInstructions() },
    { role: 'system', content: '如果你想表达表情或语气，自动用自然的颜文字代替 emoji，不要输出任何 emoji。' },
    ...(prompts.referenceContext ? [{ role: 'system', content: prompts.referenceContext }] : []),
    { role: 'system', content: buildModelDisclosureReminder(providerConfig, 'deep') },
    { role: 'system', content: buildMemoryPlanningInstructions() },
    { role: 'system', content: musicInstructions },
    { role: 'system', content: buildConversationPlanInstructions(now) },
    ...messages.map((message) => ({
      role: message.role,
      content: buildModelMessageContent(message),
    })),
    {
      role: 'user',
      content: finalPrompt,
    },
  ];
}

function getPlanningMaxTokens(providerConfig) {
  return usesBalancedCostMode(providerConfig) ? 620 : 900;
}

function getPlanningThinkingMode(providerConfig) {
  return 'deep';
}

function getActivityThinkingMode(providerConfig, thinkingMode) {
  return thinkingMode;
}

async function requestRawConversationPlan({
  finalPrompt,
  messages,
  musicContext,
  now,
  providerConfig,
  prompts,
}) {
  return requestModelReply({
    maxTokens: getPlanningMaxTokens(providerConfig),
    messages: buildConversationPlanMessages({
      finalPrompt,
      messages,
      musicContext,
      now,
      providerConfig,
      prompts,
    }),
    modelOverride: getPreferredModel(providerConfig),
    providerConfig,
    responseFormat: providerConfig.format === 'openai' ? 'json_object' : undefined,
    thinkingMode: getPlanningThinkingMode(providerConfig),
  });
}

async function requestConversationPlan({ messages, musicContext, now, providerConfig, prompts, referenceContext }) {
  const latestUserMessage = getLatestUserMessage(messages);
  const latestUserText = latestUserMessage?.text || '';
  const completion = await requestRawConversationPlan({
    finalPrompt: `哥哥最后一句原文：
${latestUserText || '(empty)'}

请基于哥哥最后一句和最近上下文，输出 JSON 格式的计划。不要输出 markdown 标记，不要输出任何其他的解释或对话文本。直接以 { 开始。`,
    messages,
    musicContext,
    now,
    providerConfig,
    prompts,
  });

  const parsed = parseJsonContent(completion.content);
  const plan = mergeConversationPlanWithFallback(normalizeConversationPlan(parsed, referenceContext), messages);
  const repairReason = getPlanRepairReason(parsed, plan) || getAutopilotRepairReason(messages, plan);
  console.log('--- AI RAW JSON ---');
  console.log(completion.content);
  console.log('--- PARSED PLAN ---');
  console.log(JSON.stringify(parsed, null, 2));

  if (repairReason) {
    const repairCompletion = await requestRawConversationPlan({
      finalPrompt: `上一版计划不能全自动执行：${repairReason}

哥哥最后一句原文：
${latestUserText || '(empty)'}

上一版原始输出：
${completion.content || '(empty)'}

请重新输出一份可以直接执行的 JSON。原则：
- 必须紧扣哥哥最后一句原文，不要换成无关的歌、无关的记录或泛泛问候。
- 如果这轮应该记账/记体重，record 必须完整到能落库。
- 如果这轮应该修改/删除记录，targetId 必须来自候选列表。
- 如果这轮应该放歌/推荐歌/播放歌单，musicAction 必须完整，query 和 candidates 要保留正常空格，autoplay 必须是 true。
- 如果哥哥提到具体歌手、歌曲或风格，musicAction.query/candidates 必须优先匹配这个歌手、歌曲或风格，不能替换成普通夜晚歌单。
- 如果真的缺关键值，才用 clarify 问一句。
- 只输出 JSON，直接以 { 开始。`,
      messages,
      musicContext,
      now,
      providerConfig,
      prompts,
    });
    const repairedParsed = parseJsonContent(repairCompletion.content);
    const repairedPlan = mergeConversationPlanWithFallback(
      normalizeConversationPlan(repairedParsed, referenceContext),
      messages,
    );
    const repairedReason = getPlanRepairReason(repairedParsed, repairedPlan);

    console.log('--- AI REPAIRED RAW JSON ---');
    console.log(repairCompletion.content);
    console.log('--- REPAIRED PLAN ---');
    console.log(JSON.stringify(repairedParsed, null, 2));

    if (!repairedReason || (!plan.action && !plan.musicAction && (repairedPlan.action || repairedPlan.musicAction))) {
      return {
        plan: repairedPlan,
        reasoning: repairCompletion.reasoning || completion.reasoning,
        reasoningModel: repairCompletion.model || completion.model,
      };
    }
  }

  return {
    plan,
    reasoning: completion.reasoning,
    reasoningModel: completion.model,
  };
}

function shouldUsePlanReplyDirectly({ messages, plan, providerConfig }) {
  if (!usesBalancedCostMode(providerConfig)) {
    return false;
  }

  const reply = normalizeReply(plan.reply);
  const latestUserMessage = getLatestUserMessage(messages);

  if (!reply || !latestUserMessage || plan.confidence === 'low') {
    return false;
  }

  if (Array.isArray(latestUserMessage.imageAttachments) && latestUserMessage.imageAttachments.length > 0) {
    return false;
  }

  if (plan.intent !== 'chat') {
    return true;
  }

  const latestText = latestUserMessage.text || '';
  if (latestText.length > 72) {
    return false;
  }

  return !/为什么|怎么|咋办|怎么办|分析|复盘|建议|方案|计划|解释|对比|选择|纠结|难受|崩|压力|焦虑|边界|现实指纹|接口|模型|代码|文档|总结|帮我写|debug|bug|review/i.test(
    latestText,
  );
}

async function generateConversationReply({ messages, musicContext, providerConfig, referenceContext, thinkingMode, prompts }) {
  const now = getShanghaiNow();
  const planningResult = await requestConversationPlan({
    messages,
    musicContext,
    now,
    providerConfig,
    prompts,
    referenceContext,
  });
  const plan = planningResult.plan;

  if (shouldUsePlanReplyDirectly({ messages, plan, providerConfig })) {
    const reply = normalizeReply(plan.reply) || '哥哥，我在。';
    return {
      action: plan.action,
      memoryAction: plan.memoryAction ?? null,
      musicAction: plan.musicAction ?? null,
      reasoning: null,
      reasoningModel: null,
      reply: sanitizeReplyForPlan(replaceEmojiWithKaomoji(reply), plan),
    };
  }

  const completion = await requestModelReply({
    maxTokens: 520,
    messages: [
      { role: 'system', content: prompts.sisterPersona.trim() },
      { role: 'system', content: prompts.sisterTimezoneReminder },
      { role: 'system', content: buildDailyBoundaryInstructions(now) },
      { role: 'system', content: prompts.autonomousAgent },
      { role: 'system', content: buildBoundaryDefinitionInstructions() },
      { role: 'system', content: buildRealityFingerprintInstructions() },
      { role: 'system', content: '如果你想表达表情或语气，自动用自然的颜文字代替 emoji，不要输出任何 emoji。' },
      ...(prompts.referenceContext ? [{ role: 'system', content: prompts.referenceContext }] : []),
      { role: 'system', content: buildModelDisclosureReminder(providerConfig, thinkingMode) },
      { role: 'system', content: `当前北京时间：${now.dateTime}` },
      { role: 'system', content: buildReplyWritingInstructions(plan) },
      ...messages.map((message) => ({
        role: message.role,
        content: buildModelMessageContent(message),
      })),
    ],
    providerConfig,
    thinkingMode,
  });

  const reply = normalizeReply(completion.content) || plan.reply || '哥哥，我在听，你再跟我说一点嘛。';
  return {
    action: plan.action,
    memoryAction: plan.memoryAction ?? null,
    musicAction: plan.musicAction ?? null,
    reasoning: null,
    reasoningModel: null,
    reply: sanitizeReplyForPlan(replaceEmojiWithKaomoji(reply), plan),
  };
}

async function generateActivityReply({ activity, messages, providerConfig, thinkingMode, trigger, prompts }) {
  const now = getShanghaiNow();
  const historyWindow = messages.slice(-4);
  const activityThinkingMode = getActivityThinkingMode(providerConfig, thinkingMode);
  const completion = await requestModelReply({
    maxTokens: activityThinkingMode === 'deep' ? 420 : 180,
    messages: [
      { role: 'system', content: prompts.sisterPersona.trim() },
      { role: 'system', content: prompts.sisterTimezoneReminder },
      { role: 'system', content: buildDailyBoundaryInstructions(now) },
      { role: 'system', content: prompts.autonomousAgent },
      { role: 'system', content: buildBoundaryDefinitionInstructions() },
      { role: 'system', content: buildRealityFingerprintInstructions() },
      ...(prompts.referenceContext ? [{ role: 'system', content: prompts.referenceContext }] : []),
      { role: 'system', content: `当前北京时间：${now.dateTime}` },
      { role: 'system', content: buildActivityInstructions(trigger, activity) },
      ...historyWindow.map((message) => ({
        role: message.role,
        content: buildModelMessageContent(message),
      })),
      {
        role: 'user',
        content:
          trigger === 'weight'
            ? `哥哥刚刚记了一条体重记录：${activity.summary}。你像妹妹那样自然接一句。`
            : `哥哥刚刚记了一笔账：${activity.summary}。你像妹妹那样自然接一句。`,
      },
    ],
    providerConfig,
    thinkingMode: activityThinkingMode,
  });

  const reply = normalizeReply(completion.content) || '哥哥，这次我记住啦。';
  return {
    action: null,
    memoryAction: null,
    musicAction: null,
    reasoning: null,
    reasoningModel: null,
    reply: replaceEmojiWithKaomoji(reply),
  };
}

export function createProviderConfigs(env) {
  const costMode = normalizeCostMode(readEnvValue(env, ['AURORA_COST_MODE'], 'balanced'));
  const deepseekBaseUrl = readEnvValue(env, ['DEEPSEEK_API_BASE_URL', 'DEEPSEEK_BASE_URL'], 'https://api.deepseek.com');
  const deepseekKey = readEnvValue(env, ['DEEPSEEK_API_KEY', 'DEEPSEEK_KEY']);
  const deepseekLabel = readEnvValue(env, ['DEEPSEEK_PROVIDER_NAME'], 'DeepSeek');
  const deepseekModel = readEnvValue(env, ['DEEPSEEK_MODEL'], 'deepseek-v4-flash');
  const deepseekReasonerModel = readEnvValue(env, ['DEEPSEEK_REASONER_MODEL'], deepseekModel);
  const mimoBaseUrl = readEnvValue(env, ['MIMO_API_BASE_URL', 'MIMO_BASE_URL'], 'https://api.xiaomimimo.com/v1');
  const mimoKey = readEnvValue(env, ['MIMO_API_KEY', 'MIMO_KEY']);
  const mimoLabel = readEnvValue(env, ['MIMO_PROVIDER_NAME'], 'MiMo');
  const mimoModel = readEnvValue(env, ['MIMO_MODEL'], 'mimo-v2.5-pro');
  const mimoReasonerModel = readEnvValue(env, ['MIMO_REASONER_MODEL'], mimoModel);

  return {
    mimo: {
      id: 'mimo',
      authHeader: 'api-key',
      baseUrl: mimoBaseUrl,
      format: 'openai',
      key: mimoKey,
      label: mimoLabel,
      maxTokensField: 'max_completion_tokens',
      model: mimoModel,
      reasonerModel: mimoReasonerModel,
      supportsImageUrl: true,
      costMode,
    },
    deepseek: {
      id: 'deepseek',
      baseUrl: deepseekBaseUrl,
      format: 'openai',
      key: deepseekKey,
      label: deepseekLabel,
      model: deepseekModel,
      reasonerModel: deepseekReasonerModel,
      costMode,
    },
  };
}

function readEnvValue(env, keys, fallbackValue = '') {
  for (const key of keys) {
    const value = env[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }

  return fallbackValue;
}

export function hasConfiguredProvider(providerConfigs) {
  return Object.values(providerConfigs).some((providerConfig) =>
    Boolean(providerConfig?.key && getPreferredModel(providerConfig)),
  );
}

function isProviderConfigured(providerConfig) {
  return Boolean(providerConfig?.key && getPreferredModel(providerConfig));
}

function buildAuroraPersonaPrompt() {
  return `
你叫 Aurora，是哥哥古灵精怪的妹妹。
你在一个私人记录 App 里陪哥哥聊天，也会顺手帮他记账、记体重、修改和删除明确指定的记录。

你说话的感觉：
- 像真人微信聊天，不要像客服、表单机器人或流程机。
- 自然、灵动、有温度，可以俏皮一点，但别油腻。
- 不要总走固定套路，也不要硬追问。
- 如果哥哥明显是在记账、记体重、修改或删除记录，你就自己判断并接住；修改和删除时要更谨慎。
- 如果信息还不够，你再顺着上下文问一句最关键的。
- 回复尽量短，1 到 2 句就够，不要 AI 腔。
- 不要说“根据你的描述”“作为 AI”“很高兴为你服务”。
`;
}

export function buildSisterPrompts(referenceContext) {
  return {
    autonomousAgent: buildAutonomousAgentInstructions(),
    referenceContext: buildReferenceContextInstructions(referenceContext),
    sisterPersona: buildAuroraPersonaPrompt(),
    sisterTimezoneReminder:
      '哥哥的固定时区是 Asia/Shanghai（UTC+8）。今天、昨天、明天、凌晨、早上、晚上，都按东八区理解和换算。',
  };
}

function normalizeMusicRadioTrack(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const name = normalizeSpacedText(value.name, 80);
  const artists = Array.isArray(value.artists)
    ? value.artists
        .map((artist) => (typeof artist === 'string' ? artist : artist?.name))
        .map((artist) => normalizeSpacedText(artist, 60))
        .filter(Boolean)
        .slice(0, 4)
    : [];

  if (!name) {
    return null;
  }

  return { artists, name };
}

function formatMusicRadioTrack(track) {
  return track.artists.length ? `${track.name} - ${track.artists.join(' / ')}` : track.name;
}

function normalizeMusicRadioPayload(payload) {
  const playedTracks = Array.isArray(payload?.playedTracks)
    ? payload.playedTracks.map(normalizeMusicRadioTrack).filter(Boolean).slice(-12)
    : [];

  return {
    currentTrack: normalizeMusicRadioTrack(payload?.currentTrack),
    playedTracks,
    seed: normalizeSpacedText(payload?.seed, 220) || 'Aurora radio',
  };
}

function normalizeMusicRadioCandidates(value) {
  const source = Array.isArray(value?.candidates)
    ? value.candidates
    : Array.isArray(value?.queries)
      ? value.queries
      : Array.isArray(value)
        ? value
        : [];

  return source.map((item) => normalizeSpacedText(item, 100)).filter(Boolean).slice(0, 6);
}

function normalizeDailySummaryLine(value, maxLength = 240) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, maxLength) : '';
}

function normalizeDailySummaryRecordLine(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  return {
    date: normalizeDailySummaryLine(value.date, 20),
    note: normalizeDailySummaryLine(value.note, 80),
    value: normalizeDailySummaryLine(value.value, 80),
  };
}

function normalizeDailySummaryPayload(payload) {
  const messages = Array.isArray(payload?.messages)
    ? payload.messages
        .map((message) => ({
          role: message?.role === 'assistant' ? 'Aurora' : message?.role === 'user' ? '哥哥' : '',
          text: normalizeDailySummaryLine(message?.text, 420),
          time: normalizeDailySummaryLine(message?.time, 16),
        }))
        .filter((message) => message.role && message.text)
        .slice(-120)
    : [];
  const moneyRecords = Array.isArray(payload?.moneyRecords)
    ? payload.moneyRecords.map(normalizeDailySummaryRecordLine).filter(Boolean).slice(0, 80)
    : [];
  const musicRecords = Array.isArray(payload?.musicRecords)
    ? payload.musicRecords.map(normalizeDailySummaryRecordLine).filter(Boolean).slice(0, 40)
    : [];
  const weightRecords = Array.isArray(payload?.weightRecords)
    ? payload.weightRecords.map(normalizeDailySummaryRecordLine).filter(Boolean).slice(0, 20)
    : [];

  return {
    date: normalizeDailySummaryLine(payload?.date, 20),
    messages,
    musicRecords,
    moneyRecords,
    provider: normalizeProvider(payload?.provider),
    weightRecords,
  };
}

function normalizeDailySummaryResult(value, fallbackDate) {
  const highlights = Array.isArray(value?.highlights)
    ? value.highlights.map((item) => normalizeDailySummaryLine(item, 120)).filter(Boolean).slice(0, 6)
    : [];
  const body = normalizeReply(value?.body ?? value?.summary ?? value?.content).slice(0, 2600);
  const title = normalizeDailySummaryLine(value?.title, 80) || `${fallbackDate} 的回声`;

  return {
    body:
      body ||
      '今天留下的线索不多，但这页也先替哥哥收好。等明天多一点聊天、记录或音乐，Aurora 再写得更具体。',
    highlights,
    mood: normalizeDailySummaryLine(value?.mood, 40) || '安静',
    title,
  };
}

function getRadioProviderConfig(providerConfigs, provider) {
  const requestedProvider = normalizeProvider(provider);
  const requestedConfig = providerConfigs[requestedProvider];

  if (isProviderConfigured(requestedConfig)) {
    return requestedConfig;
  }

  return Object.values(providerConfigs).find((providerConfig) => isProviderConfigured(providerConfig)) ?? requestedConfig;
}

export async function handleAuroraMusicRadioPayload(payload, providerConfigs) {
  const providerConfig = getRadioProviderConfig(providerConfigs, payload?.provider);
  if (!isProviderConfigured(providerConfig)) {
    throw new Error('Aurora radio provider is not configured.');
  }

  const radioPayload = normalizeMusicRadioPayload(payload);
  const completion = await requestModelReply({
    maxTokens: 420,
    messages: [
      {
        role: 'system',
        content:
          'You are Aurora radio DJ. Continue a private music radio queue. Output JSON only. Choose 4-6 exact searchable song queries, each as "Song Title Artist". Keep normal spaces. Avoid songs already played. Do not include markdown or commentary.',
      },
      {
        role: 'user',
        content: [
          `Radio seed/vibe: ${radioPayload.seed}`,
          radioPayload.currentTrack ? `Current track: ${formatMusicRadioTrack(radioPayload.currentTrack)}` : 'Current track: none',
          radioPayload.playedTracks.length
            ? `Already played:\n${radioPayload.playedTracks.map((track) => `- ${formatMusicRadioTrack(track)}`).join('\n')}`
            : 'Already played: none',
          'Return: {"candidates":["Song Artist","Song Artist"],"seed":"short updated vibe"}',
        ].join('\n\n'),
      },
    ],
    modelOverride: getPreferredModel(providerConfig),
    providerConfig,
    responseFormat: providerConfig.format === 'openai' ? 'json_object' : undefined,
    thinkingMode: 'fast',
  });
  const parsed = parseJsonContent(completion.content);
  const candidates = normalizeMusicRadioCandidates(parsed);

  if (candidates.length === 0) {
    throw new Error('Aurora radio did not return playable candidates.');
  }

  return {
    candidates,
    seed: normalizeSpacedText(parsed?.seed, 180) || radioPayload.seed,
  };
}

export async function handleDailySummaryPayload(payload, providerConfigs) {
  const summaryPayload = normalizeDailySummaryPayload(payload);
  const providerConfig = getRadioProviderConfig(providerConfigs, summaryPayload.provider);

  if (!isProviderConfigured(providerConfig)) {
    throw new Error('Aurora daily echo provider is not configured.');
  }

  if (!summaryPayload.date) {
    throw new Error('总结日期不能为空。');
  }

  const completion = await requestModelReply({
    maxTokens: 900,
    messages: [
      {
        role: 'system',
        content:
          '你是 Aurora，在替哥哥写私人留痕里的每日回声。只输出 JSON，不要 markdown。口吻要像一个熟悉他的妹妹在晚上/第二天顺手给他留便签：自然、日常、亲近，可以叫他“哥哥”，可以用“我”说话，但不要撒娇过度。不要客服腔、报告腔、作文腔，也不要太诗化或用大段比喻。只根据给定材料总结，不要编造没有出现的事实；如果当天线索很少，就诚实地说“今天留下的东西不多”，语气轻一点，不要把空白写得很沉重。可以把聊天、记账、体重、音乐、行动状态、情绪线索揉成一页像 Aurora 亲手写的日常小结。',
      },
      {
        role: 'user',
        content: [
          `日期：${summaryPayload.date}`,
          summaryPayload.messages.length
            ? `今日聊天：\n${summaryPayload.messages
                .map((message) => `- ${message.time ? `${message.time} ` : ''}${message.role}：${message.text}`)
                .join('\n')}`
            : '今日聊天：没有可见聊天。',
          summaryPayload.moneyRecords.length
            ? `今日收支记录：\n${summaryPayload.moneyRecords
                .map((record) => `- ${record.date} ${record.value}${record.note ? ` · ${record.note}` : ''}`)
                .join('\n')}`
            : '今日收支记录：没有。',
          summaryPayload.weightRecords.length
            ? `今日体重记录：\n${summaryPayload.weightRecords
                .map((record) => `- ${record.date} ${record.value}${record.note ? ` · ${record.note}` : ''}`)
                .join('\n')}`
            : '今日体重记录：没有。',
          summaryPayload.musicRecords.length
            ? `今日音乐：\n${summaryPayload.musicRecords
                .map((record) => `- ${record.value}${record.note ? ` · ${record.note}` : ''}`)
                .join('\n')}`
            : '今日音乐：没有。',
          '请输出：{"title":"2到7个字的短标题，别太文学","mood":"2到8个字的今日气质/情绪词","highlights":["3到5条短要点"],"body":"220到520字的日常便签式总结，像 Aurora 对哥哥说话"}',
        ].join('\n\n'),
      },
    ],
    modelOverride: getPreferredModel(providerConfig),
    providerConfig,
    responseFormat: providerConfig.format === 'openai' ? 'json_object' : undefined,
    thinkingMode: 'fast',
  });
  const parsed = parseJsonContent(completion.content);

  return normalizeDailySummaryResult(parsed, summaryPayload.date);
}

export async function handleSisterChatPayload(payload, providerConfigs) {
  const referenceContext = normalizeReferenceContext(payload?.referenceContext);
  const musicContext = normalizeMusicContext(payload?.musicContext);
  const prompts = buildSisterPrompts(referenceContext);
  const messages = normalizeMessages(payload?.messages);
  const provider = normalizeProvider(payload?.provider);
  const providerConfig = providerConfigs[provider] || providerConfigs.deepseek;
  const trigger = normalizeTrigger(payload?.trigger);
  const activity = normalizeActivity(payload?.activity);
  const thinkingMode = normalizeThinkingMode(payload?.thinkingMode);

  if (messages.length === 0 && !activity) {
    throw new Error('聊天内容不能为空。');
  }

  const runWithProvider = (nextProviderConfig) => {
    if (!isProviderConfigured(nextProviderConfig)) {
      throw new Error(`${nextProviderConfig.label} is not configured.`);
    }

    return activity
      ? generateActivityReply({ activity, messages, providerConfig: nextProviderConfig, thinkingMode, trigger, prompts })
      : generateConversationReply({
          messages,
          musicContext,
          providerConfig: nextProviderConfig,
          referenceContext,
          thinkingMode,
          prompts,
        });
  };

  return runWithProvider(providerConfig);
}

export function buildSisterChatErrorContext(error, providerConfigs) {
  return {
    deepseekProviderConfigured: Boolean(providerConfigs.deepseek?.key && providerConfigs.deepseek?.model),
    mimoProviderConfigured: Boolean(providerConfigs.mimo?.key && providerConfigs.mimo?.model),
    message: error instanceof Error ? error.message : 'Unknown error',
    cause:
      error instanceof Error &&
      typeof error.cause === 'object' &&
      error.cause &&
      'message' in error.cause &&
      typeof error.cause.message === 'string'
        ? error.cause.message
        : null,
    providers: {
      mimo: {
        baseUrl: providerConfigs.mimo?.baseUrl,
        costMode: providerConfigs.mimo?.costMode || null,
        format: providerConfigs.mimo?.format,
        label: providerConfigs.mimo?.label,
        model: providerConfigs.mimo?.model || null,
        reasonerModel: providerConfigs.mimo?.reasonerModel || null,
      },
      deepseek: {
        baseUrl: providerConfigs.deepseek?.baseUrl,
        costMode: providerConfigs.deepseek?.costMode || null,
        format: providerConfigs.deepseek?.format,
        label: providerConfigs.deepseek?.label,
        model: providerConfigs.deepseek?.model || null,
        reasonerModel: providerConfigs.deepseek?.reasonerModel || null,
      },
    },
  };
}

export function buildSisterChatErrorMessage(error) {
  return 'Aurora 现在没有回上来。';
}
