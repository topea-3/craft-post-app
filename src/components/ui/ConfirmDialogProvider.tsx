import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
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

  const confirm = useCallback<ConfirmFn>((nextMessage) => {
    if (resolverRef.current) {
      return Promise.resolve(false)
    }
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve
      setMessage(nextMessage)
    })
  }, [])

  useEffect(() => {
    return () => {
      resolverRef.current?.(false)
      resolverRef.current = null
    }
  }, [])

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {message !== null ? (
        <ConfirmDialog
          message={message}
          onConfirm={() => close(true)}
          onCancel={() => close(false)}
        />
      ) : null}
    </ConfirmContext.Provider>
  )
}
