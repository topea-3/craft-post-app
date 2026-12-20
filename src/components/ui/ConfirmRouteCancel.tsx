import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { useDismissConfirm } from './confirmDialogContext'

export function ConfirmRouteCancel() {
  const location = useLocation()
  const dismiss = useDismissConfirm()
  const previousKeyRef = useRef(location.key)

  useEffect(() => {
    if (previousKeyRef.current === location.key) return
    previousKeyRef.current = location.key
    dismiss()
  }, [dismiss, location.key])

  return null
}
