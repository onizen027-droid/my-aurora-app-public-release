import { createHash } from 'node:crypto';

import {
  buildSisterChatErrorContext,
  buildSisterChatErrorMessage,
  handleSisterChatPayload,
  hasConfiguredProvider,
} from './sisterChatService.mjs';

const MAX_WECHAT_HISTORY_MESSAGES = 12;
const wechatThreads = new Map();

export async function handleWechatWebhook({ env, method, providerConfigs, searchParams, readBody }) {
  const token = normalizeText(env.WECHAT_TOKEN);

  if (!token) {
    return textResponse(500, 'WECHAT_TOKEN is not configured.');
  }

  if (!verifyWechatSignature({ nonce: searchParams.get('nonce'), signature: searchParams.get('signature'), timestamp: searchParams.get('timestamp'), token })) {
    return textResponse(403, 'Invalid signature.');
  }

  if (method === 'GET') {
    return textResponse(200, searchParams.get('echostr') || '');
  }

  if (method !== 'POST') {
    return textResponse(405, 'Method not allowed.');
  }

  const encryptType = normalizeText(searchParams.get('encrypt_type'));
  if (encryptType && encryptType !== 'raw') {
    return textResponse(400, 'Encrypted WeChat messages are not supported. Use plaintext mode.');
  }

  try {
    const xml = await readBody();
    const message = parseWechatMessage(xml);

    if (!hasConfiguredProvider(providerConfigs)) {
      return xmlResponse(200, buildWechatTextResponse(message, '聊天服务还没有配置好，哥哥先等我把接口接上。'));
    }

    const reply = await buildWechatReply({ env, message, providerConfigs });
    return xmlResponse(200, buildWechatTextResponse(message, reply));
  } catch (error) {
    console.error('[wechat] request failed', buildSisterChatErrorContext(error, providerConfigs));
    return xmlResponse(200, buildWechatTextResponse(null, buildSisterChatErrorMessage(error)));
  }
}

export function verifyWechatSignature({ nonce, signature, timestamp, token }) {
  if (!nonce || !signature || !timestamp || !token) {
    return false;
  }

  const digest = createHash('sha1')
    .update([token, timestamp, nonce].sort().join(''))
    .digest('hex');

  return digest === signature;
}

export function parseWechatMessage(xml) {
  const message = {
    content: readXmlField(xml, 'Content'),
    createTime: Number(readXmlField(xml, 'CreateTime')) || 0,
    fromUserName: readXmlField(xml, 'FromUserName'),
    msgId: readXmlField(xml, 'MsgId'),
    msgType: readXmlField(xml, 'MsgType'),
    toUserName: readXmlField(xml, 'ToUserName'),
  };

  if (!message.fromUserName || !message.toUserName) {
    throw new Error('微信消息格式不完整。');
  }

  return message;
}

export function buildWechatTextResponse(message, content) {
  const toUserName = message?.fromUserName || '';
  const fromUserName = message?.toUserName || '';

  return [
    '<xml>',
    `<ToUserName><![CDATA[${toCdata(toUserName)}]]></ToUserName>`,
    `<FromUserName><![CDATA[${toCdata(fromUserName)}]]></FromUserName>`,
    `<CreateTime>${Math.floor(Date.now() / 1000)}</CreateTime>`,
    '<MsgType><![CDATA[text]]></MsgType>',
    `<Content><![CDATA[${toCdata(content)}]]></Content>`,
    '</xml>',
  ].join('');
}

async function buildWechatReply({ env, message, providerConfigs }) {
  if (message.msgType === 'event') {
    return '哥哥，我在微信这边也接上啦。直接发文字给我就行。';
  }

  if (message.msgType !== 'text') {
    return '微信这边我先只接文字，哥哥先用文字跟我说。';
  }

  const userText = normalizeText(message.content);
  if (!userText) {
    return '哥哥发空啦，再说一遍嘛。';
  }

  const conversationKey = `wechat:${message.fromUserName}`;
  const history = wechatThreads.get(conversationKey) || [];
  const messages = [...history, { role: 'user', text: userText }];
  const payload = {
    messages,
    provider: normalizeProvider(env.WECHAT_PROVIDER),
    referenceContext: [
      '当前消息来自微信公众号入口。',
      '这个入口暂时只支持文字聊天，不支持自动播放音乐，也暂时不在服务端执行记账、体重、修改、删除或长期记忆落库。',
      '如果哥哥要求这些动作，请自然说明微信入口还没接这部分，不要说已经执行完成。',
    ].join('\n'),
    trigger: 'manual',
  };
  const result = await handleSisterChatPayload(payload, providerConfigs);
  const reply = normalizeWechatReply(result);

  wechatThreads.set(conversationKey, [...messages, { role: 'assistant', text: reply }].slice(-MAX_WECHAT_HISTORY_MESSAGES));

  return reply;
}

function normalizeWechatReply(result) {
  if (result?.action || result?.memoryAction) {
    return '微信这边我先只接聊天，记账、体重和长期记忆还得在网页里动手，别让我嘴上说记好了结果没真落进去。';
  }

  if (result?.musicAction) {
    return '微信这边我先不接放歌，哥哥回网页里我再给你拉播放器。';
  }

  const reply = normalizeText(result?.reply);
  return reply || '哥哥，我在。';
}

function normalizeProvider(value) {
  return value === 'deepseek' || value === 'mimo' ? value : 'mimo';
}

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function readXmlField(xml, fieldName) {
  if (typeof xml !== 'string' || !fieldName) {
    return '';
  }

  const escapedFieldName = fieldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cdataMatch = xml.match(new RegExp(`<${escapedFieldName}>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</${escapedFieldName}>`, 'i'));
  if (cdataMatch) {
    return cdataMatch[1].trim();
  }

  const textMatch = xml.match(new RegExp(`<${escapedFieldName}>\\s*([\\s\\S]*?)\\s*</${escapedFieldName}>`, 'i'));
  return textMatch ? decodeXmlEntities(textMatch[1].trim()) : '';
}

function decodeXmlEntities(value) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function toCdata(value) {
  return normalizeText(value).replace(/\]\]>/g, ']]]]><![CDATA[>');
}

function textResponse(statusCode, body) {
  return {
    body,
    contentType: 'text/plain; charset=utf-8',
    statusCode,
  };
}

function xmlResponse(statusCode, body) {
  return {
    body,
    contentType: 'application/xml; charset=utf-8',
    statusCode,
  };
}
