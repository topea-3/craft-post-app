import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './Button'

type Props = {
  message: string
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({ message, onConfirm, onCancel }: Props) {
  const titleId = useId()
  const messageId = useId()
  const cancelButtonRef = useRef<HTMLButtonElement>(null)
  const confirmButtonRef = useRef<HTMLButtonElement>(null)
  const previouslyFocusedRef = useRef<HTMLElement | null>(null)
  const onCancelRef = useRef(onCancel)

  useEffect(() => {
    onCancelRef.current = onCancel
  }, [onCancel])

  useEffect(() => {
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

    const layout = document.querySelector('.app-layout')
    const layoutWasInert = layout?.hasAttribute('inert') ?? false
    layout?.setAttribute('inert', '')
    cancelButtonRef.current?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCancelRef.current()
        return
      }
      if (event.key !== 'Tab') return

      const buttons = [cancelButtonRef.current, confirmButtonRef.current].filter(
        (button): button is HTMLButtonElement => button != null,
      )
      if (buttons.length === 0) return

      event.preventDefault()
      const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const delta = event.shiftKey ? -1 : 1
      const nextIndex =
        currentIndex === -1
          ? event.shiftKey
            ? buttons.length - 1
            : 0
          : (currentIndex + delta + buttons.length) % buttons.length
      buttons[nextIndex]?.focus()
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      if (!layoutWasInert) {
        layout?.removeAttribute('inert')
      }
      document.removeEventListener('keydown', onKeyDown)
      previouslyFocusedRef.current?.focus()
    }
  }, [])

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
            <Button ref={cancelButtonRef} onClick={onCancel}>
              キャンセル
            </Button>
            <Button ref={confirmButtonRef} variant="primary" onClick={onConfirm}>
              確認
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
