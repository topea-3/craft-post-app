import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ConfirmDialog } from './ConfirmDialog'
import { ConfirmContext, type ConfirmFn } from './confirmDialogContext'

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null)
  const resolverRef = useRef<((value: boolean) => void) | null>(null)

  const close = useCallback((value: boolean) => {
    resolverRef.current?.(value)
    resolverRef.current = null
    setMessage(null)
  }, [])

  const dismiss = useCallback(() => {
    close(false)
  }, [close])

  const confirm = useCallback<ConfirmFn>((nextMessage) => {
    return new Promise<boolean>((resolve) => {
      const previous = resolverRef.current
      resolverRef.current = resolve
      setMessage(nextMessage)
      previous?.(false)
    })
  }, [])

  useEffect(() => {
    return () => {
      resolverRef.current?.(false)
      resolverRef.current = null
    }
  }, [])

  const value = useMemo(() => ({ confirm, dismiss }), [confirm, dismiss])
  const handleConfirm = useCallback(() => close(true), [close])
  const handleCancel = useCallback(() => close(false), [close])

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {message !== null ? (
        <ConfirmDialog message={message} onConfirm={handleConfirm} onCancel={handleCancel} />
      ) : null}
    </ConfirmContext.Provider>
  )
}
