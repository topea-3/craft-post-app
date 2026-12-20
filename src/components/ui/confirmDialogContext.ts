import { createContext, useContext } from 'react'

export type ConfirmFn = (message: string) => Promise<boolean>

export type ConfirmDialogContextValue = {
  confirm: ConfirmFn
  dismiss: () => void
}

export const ConfirmContext = createContext<ConfirmDialogContextValue | null>(null)

export function useConfirm(): ConfirmFn {
  const context = useContext(ConfirmContext)
  if (!context) {
    throw new Error('useConfirm must be used within ConfirmDialogProvider')
  }
  return context.confirm
}

export function useDismissConfirm(): () => void {
  const context = useContext(ConfirmContext)
  if (!context) {
    throw new Error('useDismissConfirm must be used within ConfirmDialogProvider')
  }
  return context.dismiss
}
