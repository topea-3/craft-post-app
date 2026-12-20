import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useBlocker, useLocation, useNavigate } from 'react-router-dom'
import { PostcardPreviewCanvas } from '../components/PostcardPreviewCanvas'
import { PrintLayerPanel } from '../components/PrintLayerPanel'
import {
  createPostcardSendsBatch,
  resolvePrintJobItems,
  resnapshotPrintJobItems,
} from '../api'
import { usePrintJob } from '../hooks/usePrintJob'
import { usePrintJobDraft } from '../hooks/usePrintJobDraft'
import {
  clearPrintNengaSelectMode,
  printSelectPathForMode,
} from '../hooks/usePrintNengaSelectMode'
import { usePrintPostcardType } from '../hooks/usePrintPostcardType'
import {
  PRINT_COMPLETE_MESSAGE,
  PRINT_NO_VALID_ITEMS_MESSAGE,
  PRINT_OPERATION_ERROR_MESSAGE,
  PRINT_PDF_FAILED_MESSAGE,
  PRINT_PDF_SAVE_FAILED_AFTER_SEND_MESSAGE,
  PRINT_PREFS_SAVED_MESSAGE,
  PRINT_RESNAPSHOT_FAILED_MESSAGE,
  PRINT_RESOLVE_INVALID_MESSAGE,
  PRINT_SEND_FAILED_MESSAGE,
  PRINT_MOCHU_IN_BATCH_MESSAGE,
  PRINT_TEST_PRINT_INFO_MESSAGE,
  PRINT_UNSAVED_LEAVE_MESSAGE,
} from '../messages'
import type { ExcludedAlert, PrintJobItem } from '../types'
import { parseAddressEntriesInvalidError, POSTCARD_TYPE_OPTIONS } from '../types'
import { PrintTestPrintBanner } from '../components/PrintTestPrintBanner'
import { useSendYearDecision } from '../hooks/useSendYearDecision'
import { useConfirm, useDismissConfirm } from '../../../components/ui/confirmDialogContext'

type LocationState = {
  items?: PrintJobItem[]
  excludedAlerts?: ExcludedAlert[]
}

function isMochuSendBatchError(error: unknown): boolean {
  const text = typeof error === 'string' ? error : String(error ?? '')
  return text.includes('喪中')
}

export function PrintPreviewPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const confirm = useConfirm()
  const dismissConfirm = useDismissConfirm()
  const state = (location.state ?? {}) as LocationState
  const { selectedIds, removeIds, setExcludedAlerts, clearDraft } = usePrintJobDraft()
  const { postcardType } = usePrintPostcardType()
  const { isTestPrint } = useSendYearDecision(postcardType)

  const [items, setItems] = useState<PrintJobItem[]>(state.items ?? [])
  const [pageExcludedAlerts, setPageExcludedAlerts] = useState<ExcludedAlert[]>(
    state.excludedAlerts ?? [],
  )
  const [pageIndex, setPageIndex] = useState(0)
  const [loading, setLoading] = useState(!state.items)
  const [error, setError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pendingPrintJobId, setPendingPrintJobId] = useState<string | null>(null)
  const [pendingSnapshots, setPendingSnapshots] = useState<PrintJobItem[] | null>(null)
  const [pendingDownloadOnly, setPendingDownloadOnly] = useState(false)
  const pendingPdfRef = useRef<{ save: (name?: string) => void } | null>(null)
  const pendingTypeRef = useRef<typeof postcardType | null>(null)
  const printingRef = useRef(false)
  const bypassBlockerRef = useRef(false)

  const onItemsChange = useCallback((next: PrintJobItem[]) => {
    setItems(next)
  }, [])

  const job = usePrintJob({
    postcardType,
    items,
    onItemsChange,
  })

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !bypassBlockerRef.current &&
      job.isDirty &&
      currentLocation.pathname !== nextLocation.pathname,
  )

  const blockerRef = useRef(blocker)
  blockerRef.current = blocker
  const confirmRef = useRef(confirm)
  confirmRef.current = confirm
  const dismissConfirmRef = useRef(dismissConfirm)
  dismissConfirmRef.current = dismissConfirm

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    let cancelled = false
    void (async () => {
      const confirmed = await confirmRef.current(PRINT_UNSAVED_LEAVE_MESSAGE)
      if (cancelled) return
      const current = blockerRef.current
      if (current.state !== 'blocked') return
      if (confirmed) {
        current.proceed()
      } else {
        current.reset()
      }
    })()
    return () => {
      cancelled = true
      dismissConfirmRef.current()
    }
  }, [blocker.state, location.key])

  useEffect(() => {
    if (!job.isDirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [job.isDirty])

  // Load items if navigated without state (e.g. refresh → back to select)
  useEffect(() => {
    if (selectedIds.length === 0) {
      navigate(printSelectPathForMode(), { replace: true })
      return
    }
    if (state.items && state.items.length > 0) {
      setItems(job.ensureItemVisibility(state.items))
      return
    }
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const result = await resolvePrintJobItems(selectedIds)
        if (cancelled) return
        if (result.items.length === 0) {
          setExcludedAlerts(result.excludedAlerts)
          setPageExcludedAlerts(result.excludedAlerts)
          setError(PRINT_NO_VALID_ITEMS_MESSAGE)
          navigate(printSelectPathForMode())
          return
        }
        setItems(job.ensureItemVisibility(result.items))
        setExcludedAlerts(result.excludedAlerts)
        setPageExcludedAlerts(result.excludedAlerts)
      } catch (e) {
        if (cancelled) return
        const invalid = parseAddressEntriesInvalidError(e)
        if (invalid) {
          removeIds(invalid.entries.map((x) => x.address_entry_id))
          setError(PRINT_RESOLVE_INVALID_MESSAGE)
          navigate(printSelectPathForMode())
          return
        }
        console.error('resolve_print_job_items failed:', e)
        setError(PRINT_OPERATION_ERROR_MESSAGE)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const currentItem = items[pageIndex] ?? null
  const pageLabel = useMemo(
    () => (items.length === 0 ? '0 / 0' : `${pageIndex + 1} / ${items.length}`),
    [items.length, pageIndex],
  )

  const confirmLeaveIfDirty = useCallback(async () => {
    if (!job.isDirty) return true
    return confirm(PRINT_UNSAVED_LEAVE_MESSAGE)
  }, [confirm, job.isDirty])

  const handleBack = async () => {
    if (!(await confirmLeaveIfDirty())) return
    bypassBlockerRef.current = true
    navigate('/print/confirm', {
      state: { items, excludedAlerts: pageExcludedAlerts },
    })
  }

  const handleCancel = async () => {
    if (!(await confirmLeaveIfDirty())) return
    bypassBlockerRef.current = true
    clearDraft()
    clearPrintNengaSelectMode()
    navigate('/addresses')
  }

  const handleSavePrefs = async () => {
    const ok = await job.savePrefs()
    if (ok) setStatusMessage(PRINT_PREFS_SAVED_MESSAGE)
  }

  const handlePrint = async () => {
    // busy は非同期なので、同期ロックで二重起動を防ぐ。送付再試行待ちは新規ジョブを始めない。
    if (
      printingRef.current ||
      busy ||
      items.length === 0 ||
      pendingPrintJobId ||
      pendingDownloadOnly ||
      !job.prefsReady
    ) {
      return
    }
    printingRef.current = true
    setBusy(true)
    setError(null)
    setStatusMessage(null)

    const typeAtStart = postcardType
    let printJobId: string | null = null
    let withVisibility: PrintJobItem[] | null = null
    try {
      try {
        const snapped = await resnapshotPrintJobItems(items)
        withVisibility = snapped.map((item, i) => ({
          ...item,
          layerVisibility: items[i]?.layerVisibility ?? item.layerVisibility,
        }))
      } catch (e) {
        console.error('resnapshot failed:', e)
        setError(PRINT_RESNAPSHOT_FAILED_MESSAGE)
        return
      }

      printJobId = crypto.randomUUID()
      let pdf
      try {
        const { renderPrintPdf } = await import('../render/htmlCapture/renderPrintPdf')
        pdf = await renderPrintPdf({
          items: withVisibility,
          layoutSpec: job.layoutSpec,
          layoutOffsets: job.layoutOffsets,
        })
      } catch (e) {
        console.error('PDF render failed:', e)
        printJobId = null
        setError(PRINT_PDF_FAILED_MESSAGE)
        return
      }

      let skippedTestPrint = false
      try {
        const batchResult = await createPostcardSendsBatch({
          printJobId,
          postcardType: typeAtStart,
          items: withVisibility,
        })
        skippedTestPrint = Boolean(batchResult.skipped)
        clearPrintNengaSelectMode()
      } catch (sendErr) {
        console.error('create_postcard_sends_batch failed:', sendErr)
        if (isMochuSendBatchError(sendErr)) {
          // 再試行しても同じ失敗になるため、保留ジョブにせず対象選択へ戻す案内
          printJobId = null
          pendingPdfRef.current = pdf
          setPendingDownloadOnly(true)
          setError(PRINT_MOCHU_IN_BATCH_MESSAGE)
          return
        }
        setPendingPrintJobId(printJobId)
        setPendingSnapshots(withVisibility)
        pendingTypeRef.current = typeAtStart
        pendingPdfRef.current = pdf
        setPendingDownloadOnly(false)
        setError(PRINT_SEND_FAILED_MESSAGE)
        return
      }

      // 送付成功（またはテスト印刷スキップ）後は保留ジョブを解放してから PDF 保存
      printJobId = null
      setPendingPrintJobId(null)
      setPendingSnapshots(null)
      pendingTypeRef.current = null
      try {
        pdf.save(`postcard-address-${Date.now()}.pdf`)
        pendingPdfRef.current = null
        setPendingDownloadOnly(false)
        setStatusMessage(
          skippedTestPrint ? PRINT_TEST_PRINT_INFO_MESSAGE : PRINT_COMPLETE_MESSAGE,
        )
      } catch (saveErr) {
        console.error('pdf.save failed after send:', saveErr)
        pendingPdfRef.current = pdf
        setPendingDownloadOnly(true)
        setError(PRINT_PDF_SAVE_FAILED_AFTER_SEND_MESSAGE)
      }
    } catch (e) {
      console.error('print failed:', e)
      printJobId = null
      setError(PRINT_OPERATION_ERROR_MESSAGE)
    } finally {
      setBusy(false)
      printingRef.current = false
    }
  }

  const handleRetrySend = async () => {
    if (printingRef.current || busy || !pendingPrintJobId || !pendingSnapshots) return
    printingRef.current = true
    setBusy(true)
    setError(null)
    const typeForRetry = pendingTypeRef.current ?? postcardType
    try {
      const batchResult = await createPostcardSendsBatch({
        printJobId: pendingPrintJobId,
        postcardType: typeForRetry,
        items: pendingSnapshots,
      })
      clearPrintNengaSelectMode()
      setPendingPrintJobId(null)
      setPendingSnapshots(null)
      pendingTypeRef.current = null
      try {
        pendingPdfRef.current?.save(`postcard-address-${Date.now()}.pdf`)
        pendingPdfRef.current = null
        setPendingDownloadOnly(false)
        setStatusMessage(
          batchResult.skipped ? PRINT_TEST_PRINT_INFO_MESSAGE : PRINT_COMPLETE_MESSAGE,
        )
      } catch (saveErr) {
        console.error('pdf.save failed after retry send:', saveErr)
        setPendingDownloadOnly(true)
        setError(PRINT_PDF_SAVE_FAILED_AFTER_SEND_MESSAGE)
      }
    } catch (e) {
      console.error('retry send failed:', e)
      if (isMochuSendBatchError(e)) {
        setPendingPrintJobId(null)
        setPendingSnapshots(null)
        pendingTypeRef.current = null
        setPendingDownloadOnly(Boolean(pendingPdfRef.current))
        setError(PRINT_MOCHU_IN_BATCH_MESSAGE)
        return
      }
      setError(PRINT_SEND_FAILED_MESSAGE)
    } finally {
      setBusy(false)
      printingRef.current = false
    }
  }

  const handleRedownloadPdf = () => {
    if (!pendingPdfRef.current) return
    try {
      pendingPdfRef.current.save(`postcard-address-${Date.now()}.pdf`)
      pendingPdfRef.current = null
      setPendingDownloadOnly(false)
      setError(null)
      setStatusMessage(PRINT_COMPLETE_MESSAGE)
    } catch (e) {
      console.error('pdf redownload failed:', e)
      setError(PRINT_PDF_SAVE_FAILED_AFTER_SEND_MESSAGE)
    }
  }

  if (loading) {
    return (
      <div className="print-page">
        <p className="print-loading">読み込み中…</p>
      </div>
    )
  }

  return (
    <div className="print-page print-preview-page">
      <div className="print-page-header print-preview-header">
        <button type="button" onClick={() => void handleBack()} disabled={busy}>
          ← 戻る
        </button>
        <h1 className="print-page-title">印刷プレビュー</h1>
        <p className="print-type-fixed" aria-label="はがき種別">
          種別:{' '}
          {POSTCARD_TYPE_OPTIONS.find((o) => o.value === postcardType)?.label ?? postcardType}
        </p>
        <button
          type="button"
          onClick={() => job.resetOffsets(job.selectedLayerId ?? undefined)}
          disabled={busy || !job.prefsReady}
        >
          基準に戻す
        </button>
        <button
          type="button"
          className="print-primary-button"
          onClick={handlePrint}
          disabled={
            busy ||
            items.length === 0 ||
            !!pendingPrintJobId ||
            pendingDownloadOnly ||
            !job.prefsReady
          }
        >
          {busy && !pendingPrintJobId
            ? '処理中…'
            : !job.prefsReady
              ? 'レイアウト読込中…'
              : '印刷'}
        </button>
        {pendingPrintJobId && (
          <button type="button" onClick={handleRetrySend} disabled={busy}>
            再試行
          </button>
        )}
        {pendingDownloadOnly && (
          <button type="button" onClick={handleRedownloadPdf} disabled={busy}>
            PDFを再ダウンロード
          </button>
        )}
        <button type="button" onClick={() => void handleCancel()} disabled={busy}>
          キャンセル
        </button>
      </div>

      <PrintTestPrintBanner visible={isTestPrint} />

      {items.length > 1 && (
        <div className="print-page-nav">
          <button
            type="button"
            disabled={pageIndex <= 0 || busy}
            onClick={() => setPageIndex((i) => Math.max(0, i - 1))}
          >
            ≪
          </button>
          <span>{pageLabel}</span>
          <button
            type="button"
            disabled={pageIndex >= items.length - 1 || busy}
            onClick={() => setPageIndex((i) => Math.min(items.length - 1, i + 1))}
          >
            ≫
          </button>
        </div>
      )}

      {error && <p className="print-error">{error}</p>}
      {error === PRINT_MOCHU_IN_BATCH_MESSAGE && (
        <p className="print-page-actions">
          <button
            type="button"
            className="btn btn-label btn-normal"
            onClick={() => {
              void (async () => {
                if (!(await confirmLeaveIfDirty())) return
                bypassBlockerRef.current = true
                navigate(printSelectPathForMode())
              })()
            }}
            disabled={busy}
          >
            対象選択に戻る
          </button>
        </p>
      )}
      {statusMessage && <p className="print-status">{statusMessage}</p>}
      {job.prefsError && <p className="print-error">{job.prefsError}</p>}
      {!job.prefsReady && (
        <p className="print-loading" role="status">
          レイアウト設定を読み込み中…
        </p>
      )}

      <div className="print-preview-body">
        {currentItem && (
          <PostcardPreviewCanvas
            item={currentItem}
            layoutSpec={job.layoutSpec}
            layoutOffsets={job.layoutOffsets}
            selectedLayerId={job.prefsReady ? job.selectedLayerId : null}
            onSelectLayer={job.prefsReady ? job.setSelectedLayerId : () => {}}
            onOffsetChange={job.prefsReady ? job.setOffset : () => {}}
          />
        )}
        {currentItem && (
          <PrintLayerPanel
            visibility={currentItem.layerVisibility}
            selectedLayerId={job.selectedLayerId}
            onSelectLayer={job.setSelectedLayerId}
            onToggleVisibility={(id, visible) =>
              job.setLayerVisibility(pageIndex, id, visible)
            }
            onSavePrefs={handleSavePrefs}
            savingPrefs={job.savingPrefs}
            prefsDisabled={busy || !job.prefsReady}
          />
        )}
      </div>
    </div>
  )
}
