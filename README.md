# Aurora

Aurora is a private companion dashboard for daily chat, memory, money notes, weight tracking, music control, and daily echo summaries.

The app can run locally with browser storage, or switch to Supabase-backed cloud mode when the required environment variables are configured.

## Features

- Companion chat with local memory context
- Daily echo summaries generated from the current day and previous summary
- Weight records with trend and goal progress
- Income and expense records
- Music/radio control hooks
- Optional cloud sync through Supabase
- Optional TTS generation for daily echo voice

## Local Development

```bash
npm install
npm run dev
```

## Build Preview

```bash
npm run build
npm run preview
```

## Environment Variables

Copy `.env.example` to `.env.local` and fill in your own private values.

Never commit real API keys, Supabase service-role keys, cookies, or webhook tokens.

Important variables:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `CRON_SECRET`
- `MIMO_API_KEY`
- `DEEPSEEK_API_KEY`
- `SILICONFLOW_API_KEY`
- `NETEASE_COOKIE`
- `WECHAT_TOKEN`

Only `VITE_*` variables are exposed to the browser bundle. Server-only keys must stay in local or deployment environment settings.
