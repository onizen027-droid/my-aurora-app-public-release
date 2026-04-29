-- 先到 Supabase Dashboard -> Integrations -> Cron 启用 pg_cron。
-- 这份脚本会做三件事：
-- 1. 删除旧的 welcome 消息
-- 2. 让聊天按“每天北京时间 00:00 切换上下文窗口”的规则运行
-- 3. 每天北京时间 00:00 自动清掉上一窗口的聊天记录
--
-- Supabase Cron 使用 UTC 时间：
-- - 北京时间 00:00 = UTC 前一天 16:00

delete from public.chat_messages
where conversation_key = 'default'
  and source = 'welcome';

delete from public.chat_messages
where source = 'wake';

create or replace function public.get_chat_window_key(reference_ts timestamptz default now())
returns text
language sql
stable
set search_path = public
as $$
  select 'daily-' || to_char(
    (reference_ts at time zone 'Asia/Shanghai')::date,
    'YYYY-MM-DD'
  );
$$;

create or replace function public.get_chat_window_start(reference_ts timestamptz default now())
returns timestamptz
language sql
stable
set search_path = public
as $$
  select (((reference_ts at time zone 'Asia/Shanghai')::date)::timestamp + time '00:00') at time zone 'Asia/Shanghai';
$$;

create or replace function public.build_chat_window_handoff_summary(reference_ts timestamptz default now())
returns text
language sql
stable
set search_path = public
as $$
  with recent_messages as (
    select
      created_at,
      id,
      role,
      left(regexp_replace(text, '\s+', ' ', 'g'), 88) as text
    from public.chat_messages
    where conversation_key = public.get_chat_window_key(reference_ts - interval '1 day')
      and role <> 'system'
      and source not in ('summary', 'wake', 'welcome')
    order by created_at desc, id desc
    limit 6
  )
  select
    case
      when exists (select 1 from recent_messages) then
        '昨天聊天窗口最后聊到：' || E'\n' ||
        (
          select string_agg(
            '- ' || case when role = 'user' then '哥哥' else 'Aurora' end || '：' || text,
            E'\n'
            order by created_at, id
          )
          from recent_messages
        )
      else null
    end;
$$;

create or replace function public.cleanup_chat_messages_daily()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_window_key text;
  chat_window_start timestamptz;
  handoff_summary text;
begin
  current_window_key := public.get_chat_window_key(now());
  chat_window_start := public.get_chat_window_start(now());
  handoff_summary := public.build_chat_window_handoff_summary(now());

  if handoff_summary is not null
    and not exists (
      select 1
      from public.chat_messages
      where conversation_key = current_window_key
        and source = 'summary'
    )
  then
    insert into public.chat_messages (
      id,
      created_at,
      role,
      source,
      text,
      reasoning_text,
      conversation_key
    )
    values (
      gen_random_uuid(),
      chat_window_start,
      'system',
      'summary',
      handoff_summary,
      null,
      current_window_key
    );
  end if;

  delete from public.chat_messages
  where coalesce(conversation_key, '') <> current_window_key;
end;
$$;

select cron.unschedule(jobid)
from cron.job
where jobname in ('aurora-chat-cleanup-utc8', 'aurora-chat-wake-utc8');

drop function if exists public.insert_daily_wake_message();

select cron.schedule(
  'aurora-chat-cleanup-utc8',
  '0 16 * * *',
  $$select public.cleanup_chat_messages_daily();$$
);
