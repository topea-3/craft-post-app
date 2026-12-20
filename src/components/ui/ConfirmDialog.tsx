import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'

type Props = {
  message: string
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({ message, onConfirm, onCancel }: Props) {
  const titleId = useId()
  const messageId = useId()
  const cancelButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelButtonRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCancel()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onCancel])

  return createPortal(
    <div
      className="dialog-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={messageId}
    >
      <div className="dialog-panel confirm-dialog-panel">
        <h2 id={titleId} className="dialog-title">
          確認
        </h2>
        <div className="dialog-body">
          <p id={messageId}>{message}</p>
          <div className="confirm-dialog-actions">
            <button
              ref={cancelButtonRef}
              type="button"
              className="btn btn-label btn-normal"
              onClick={onCancel}
            >
              キャンセル
            </button>
            <button type="button" className="btn btn-label btn-primary" onClick={onConfirm}>
              確認
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
