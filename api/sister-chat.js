import {
  buildSisterChatErrorContext,
  buildSisterChatErrorMessage,
  createProviderConfigs,
  handleSisterChatPayload,
  hasConfiguredProvider,
} from '../server/sisterChatService.mjs';

export const config = {
  maxDuration: 60,
};

export default async function handler(request, response) {
  const providerConfigs = createProviderConfigs(process.env);

  if (request.method !== 'POST') {
    return response.status(405).json({ error: 'Method not allowed' });
  }

  if (!hasConfiguredProvider(providerConfigs)) {
    return response.status(500).json({ error: '聊天服务还没有配置好。' });
  }

  try {
    const result = await handleSisterChatPayload(request.body, providerConfigs);
    return response.status(200).json(result);
  } catch (error) {
    console.error('[api/sister-chat] request failed', buildSisterChatErrorContext(error, providerConfigs));
    return response.status(500).json({ error: buildSisterChatErrorMessage(error) });
  }
}
