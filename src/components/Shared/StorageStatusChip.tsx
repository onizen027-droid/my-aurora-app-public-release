import { Cloud, CloudOff } from 'lucide-react';
import { storageMode } from '../../lib/appData';

export function StorageStatusChip() {
  const isCloud = storageMode === 'cloud';

  return (
    <span className="status-chip" title={isCloud ? '云端同步' : '本地模式'}>
      {isCloud ? <Cloud size={14} /> : <CloudOff size={14} />}
    </span>
  );
}
