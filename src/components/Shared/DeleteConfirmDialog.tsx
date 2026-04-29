import { useId } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';

type DeleteConfirmDialogProps = {
  description: string;
  details?: string[];
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
};

export function DeleteConfirmDialog({
  description,
  details = [],
  isDeleting,
  onCancel,
  onConfirm,
  title,
}: DeleteConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();

  useEscapeToClose(true, () => {
    if (!isDeleting) {
      onCancel();
    }
  });

  return createPortal(
    <>
      <div className="popover-backdrop" onClick={isDeleting ? undefined : onCancel} />
      <section
        className="popover-card confirm-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <div className="confirm-icon" aria-hidden="true">
          <AlertTriangle size={22} />
        </div>

        <div className="confirm-content">
          <h2 id={titleId} className="confirm-title">
            {title}
          </h2>
          <p id={descriptionId} className="confirm-description">
            {description}
          </p>

          {details.length > 0 ? (
            <div className="confirm-detail-list">
              {details.map((detail, index) => (
                <div key={`${index}-${detail}`} className="confirm-detail-item">
                  {detail}
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div className="confirm-actions">
          <button type="button" className="secondary-button" onClick={onCancel} disabled={isDeleting} autoFocus>
            取消
          </button>
          <button
            type="button"
            className="primary-button confirm-delete-button"
            onClick={onConfirm}
            disabled={isDeleting}
          >
            <Trash2 size={15} />
            {isDeleting ? '删除中...' : '确认删除'}
          </button>
        </div>
      </section>
    </>,
    document.body,
  );
}
