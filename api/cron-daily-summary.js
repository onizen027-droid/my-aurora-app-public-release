import {
  buildSisterChatErrorContext,
  buildSisterChatErrorMessage,
  createProviderConfigs,
  hasConfiguredProvider,
} from '../server/sisterChatService.mjs';
import { handleDailySummaryCron } from '../server/dailySummaryCronService.mjs';

export const config = {
  maxDuration: 60,
};

export default async function handler(request, response) {
  const providerConfigs = createProviderConfigs(process.env);

  if (request.method !== 'GET' && request.method !== 'POST') {
    return response.status(405).json({ error: 'Method not allowed' });
  }

  if (process.env.CRON_SECRET && request.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return response.status(401).json({ error: 'Unauthorized' });
  }

  if (!hasConfiguredProvider(providerConfigs)) {
    return response.status(500).json({ error: '每日回声服务还没有配置好。' });
  }

  try {
    const result = await handleDailySummaryCron({
      env: process.env,
      providerConfigs,
    });
    return response.status(200).json(result);
  } catch (error) {
    console.error('[api/cron-daily-summary] request failed', buildSisterChatErrorContext(error, providerConfigs));
    return response.status(500).json({ error: buildSisterChatErrorMessage(error) });
  }
}
