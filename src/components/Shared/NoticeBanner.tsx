import { AlertCircle } from 'lucide-react';
import type { NoticeState } from '../../lib/dashboard';

interface NoticeBannerProps {
  notice: NoticeState;
}

export function NoticeBanner({ notice }: NoticeBannerProps) {
  if (!notice) {
    return null;
  }

  return (
    <div className={`notice-banner ${notice.tone}`}>
      <AlertCircle size={16} />
      <span>{notice.text}</span>
    </div>
  );
}
