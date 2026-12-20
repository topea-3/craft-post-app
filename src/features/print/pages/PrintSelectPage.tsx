import { useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Link, useNavigate } from 'react-router-dom'
import { PaginationControls } from '../../../components/PaginationControls'
import {
  formatAddressSingleLine,
  formatDisplayName,
  formatPostalCode,
} from '../../address/types'
import { useAddressEntryList } from '../../address/useAddressEntryList'
import {
  filterActiveAddressEntryIds,
  listMochuReceiptAddressEntryIds,
  listNengaSendExcludedAddressEntryIds,
  resolvePrintJobItems,
} from '../api'
import { usePrintJobDraft } from '../hooks/usePrintJobDraft'
import {
  clearPrintNengaSelectMode,
  writePrintNengaSelectMode,
} from '../hooks/usePrintNengaSelectMode'
import { usePrintPostcardType } from '../hooks/usePrintPostcardType'
import { useSendYearDecision } from '../hooks/useSendYearDecision'
import { PrintTestPrintBanner } from '../components/PrintTestPrintBanner'
import {
  PRINT_EXCLUDED_BANNER,
  PRINT_MOCHU_LOAD_FAILED_MESSAGE,
  PRINT_MOCHU_STATUS_LABEL,
  PRINT_NENGA_TARGET_EXCLUDED_STATUS_LABEL,
  PRINT_NENGA_TARGET_LOAD_FAILED_MESSAGE,
  PRINT_NENGA_TARGET_PENDING_MESSAGE,
  PRINT_NENGA_TARGET_PRUNE_MESSAGE,
  PRINT_NO_VALID_ITEMS_MESSAGE,
  PRINT_OPERATION_ERROR_MESSAGE,
  PRINT_PRUNE_MESSAGE,
  PRINT_RESOLVE_INVALID_MESSAGE,
  PRINT_SELECT_EMPTY_MESSAGE,
  PRINT_SELECT_LABELS_PENDING_MESSAGE,
  PRINT_SELECT_MAX_MESSAGE,
  PRINT_SELECT_NO_OK_ON_PAGE_MESSAGE,
  PRINT_SEND_YEAR_PENDING_MESSAGE,
} from '../messages'
import {
  excludedAlertLabel,
  excludedReasonLabel,
  MAX_PRINT_SELECTION,
  parseAddressEntriesInvalidError,
} from '../types'

const PAGE_SIZE = 20

export function PrintSelectPage() {
  const navigate = useNavigate()
  const { postcardType } = usePrintPostcardType()
  const { decision, error: sendYearError, isTestPrint } = useSendYearDecision(postcardType)
  const {
    selectedIds,
    excludedAlerts,
    toggleId,
    removeIds,
    applyActiveFilterDiff,
    setExcludedAlerts,
    setSelectedIds,
    clearDraft,
  } = usePrintJobDraft()

  const [searchText, setSearchText] = useState('')
  const [page, setPage] = useState(1)
  const [pruneMessage, setPruneMessage] = useState<string | null>(null)
  const [bannerError, setBannerError] = useState<string | null>(null)
  const [senderLabels, setSenderLabels] = useState<Record<string, string | null>>({})
  const [mochuIds, setMochuIds] = useState<Set<string>>(() => new Set())
  /** 未取得を ready と誤認しないよう初期 true（fail-closed） */
  const [mochuLoading, setMochuLoading] = useState(true)
  const [mochuFetchedYear, setMochuFetchedYear] = useState<number | null>(null)
  const [mochuError, setMochuError] = useState(false)
  const [excludedTargetIds, setExcludedTargetIds] = useState<Set<string>>(() => new Set())
  const [targetLoading, setTargetLoading] = useState(true)
  const [targetError, setTargetError] = useState(false)
  const [targetReady, setTargetReady] = useState(false)
  const [targetPruneMessage, setTargetPruneMessage] = useState<string | null>(null)
  const [resolving, setResolving] = useState(false)
  const pruneDoneRef = useRef(false)
  const selectedIdsRef = useRef(selectedIds)
  selectedIdsRef.current = selectedIds

  const needsMochuGate = postcardType === 'nenga' && decision?.kind === 'year'
  const needsNengaTargetGate = postcardType === 'nenga'
  const sendYearReady = decision != null && !sendYearError
  const mochuReady =
    !needsMochuGate ||
    (!mochuLoading &&
      !mochuError &&
      decision?.kind === 'year' &&
      mochuFetchedYear === decision.year)
  const nengaTargetReady =
    !needsNengaTargetGate || (!targetLoading && !targetError && targetReady)
  /** 年賀状で送付年／喪中が未確定・失敗の間は選択追加と進行を止める（fail-closed） */
  const mourningGateBlocked = postcardType === 'nenga' && (!sendYearReady || !mochuReady)
  const nengaTargetBlocked = needsNengaTargetGate && !nengaTargetReady
  const selectionBlocked = mourningGateBlocked || nengaTargetBlocked

  const { items, total, isLoading, error } = useAddressEntryList({
    searchText,
    sortKey: 'nameKana',
    sortOrder: 'asc',
    page,
    pageSize: PAGE_SIZE,
  })

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const selectedCount = selectedIds.length

  useEffect(() => {
    writePrintNengaSelectMode('normal')
  }, [])

  // Entrance prune: filter_active on draft IDs (set-difference only)
  useEffect(() => {
    if (pruneDoneRef.current) return
    pruneDoneRef.current = true
    const requestedIds = [...selectedIds]
    if (requestedIds.length === 0) return

    let cancelled = false
    ;(async () => {
      try {
        const active = await filterActiveAddressEntryIds(requestedIds)
        if (cancelled) return
        const removed = applyActiveFilterDiff(requestedIds, active)
        if (removed > 0) {
          setPruneMessage(PRINT_PRUNE_MESSAGE(removed))
        }
      } catch (e) {
        // IPC/DB failure → do not touch draft
        console.error('filter_active_address_entry_ids failed:', e)
      }
    })()
    return () => {
      cancelled = true
    }
    // intentionally once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 喪中除外: 年賀状かつ送付年が決まっているときのみ（取得失敗は fail-closed）
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (postcardType !== 'nenga' || decision?.kind !== 'year') {
        if (!cancelled) {
          setMochuIds(new Set())
          setMochuLoading(false)
          setMochuError(false)
          setMochuFetchedYear(null)
        }
        return
      }
      const targetYear = decision.year
      setMochuLoading(true)
      setMochuError(false)
      setMochuFetchedYear(null)
      try {
        const ids = await listMochuReceiptAddressEntryIds(targetYear - 1)
        if (cancelled) return
        const set = new Set(ids)
        setMochuIds(set)
        setMochuError(false)
        setMochuFetchedYear(targetYear)
        // draft に喪中が残っていれば外す
        setSelectedIds((prev) => {
          const next = prev.filter((id) => !set.has(id))
          return next.length === prev.length ? prev : next
        })
      } catch (e) {
        if (cancelled) return
        console.error('list_mochu_receipt_address_entry_ids failed:', e)
        setMochuIds(new Set())
        setMochuFetchedYear(null)
        setMochuError(true)
      } finally {
        if (!cancelled) setMochuLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [postcardType, decision, setSelectedIds])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (postcardType !== 'nenga') {
        if (!cancelled) {
          setExcludedTargetIds(new Set())
          setTargetLoading(false)
          setTargetError(false)
          setTargetReady(true)
          setTargetPruneMessage(null)
        }
        return
      }
      setTargetLoading(true)
      setTargetError(false)
      setTargetReady(false)
      setTargetPruneMessage(null)
      try {
        const ids = await listNengaSendExcludedAddressEntryIds()
        if (cancelled) return
        const excluded = new Set(ids)
        setExcludedTargetIds(excluded)
        setTargetError(false)
        setTargetReady(true)
        const removed = selectedIdsRef.current.filter((id) => excluded.has(id)).length
        setSelectedIds((prev) => {
          const next = prev.filter((id) => !excluded.has(id))
          return next.length === prev.length ? prev : next
        })
        if (removed > 0) {
          setTargetPruneMessage(PRINT_NENGA_TARGET_PRUNE_MESSAGE(removed))
        }
      } catch (e) {
        if (cancelled) return
        console.error('list_nenga_send_excluded_address_entry_ids failed:', e)
        setExcludedTargetIds(new Set())
        setTargetReady(false)
        setTargetError(true)
      } finally {
        if (!cancelled) setTargetLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [postcardType, setSelectedIds])

  const mochuIdSet = useMemo(() => mochuIds, [mochuIds])

  // Resolve sender link labels for visible rows
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const next: Record<string, string | null> = {}
      await Promise.all(
        items.map(async (item) => {
          try {
            const senderId = await invoke<string | null>('get_sender_id_by_address_entry_id', {
              addressEntryId: item.id,
            })
            if (!senderId) {
              next[item.id] = null
              return
            }
            const sender = await invoke<{ label: string; archived: boolean }>('get_sender_entry', {
              id: senderId,
            })
            next[item.id] = sender.archived ? null : sender.label
          } catch {
            next[item.id] = null
          }
        }),
      )
      if (!cancelled) {
        setSenderLabels((prev) => ({ ...prev, ...next }))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [items])

  const handleToggle = (id: string, excluded: boolean, known: boolean) => {
    const checked = selectedIds.includes(id)
    // ラベル未解決・除外行でも既選択なら解除を許可（ラベル遅延到着でロックされるのを防ぐ）
    if (!known && !checked) return
    if (excluded && !checked) return
    if (!checked && selectionBlocked) {
      setBannerError(
        targetError
          ? PRINT_NENGA_TARGET_LOAD_FAILED_MESSAGE
          : mochuError
            ? PRINT_MOCHU_LOAD_FAILED_MESSAGE
            : nengaTargetBlocked
              ? PRINT_NENGA_TARGET_PENDING_MESSAGE
              : sendYearError
                ? PRINT_OPERATION_ERROR_MESSAGE
                : PRINT_SEND_YEAR_PENDING_MESSAGE,
      )
      return
    }
    if (!checked && selectedIds.length >= MAX_PRINT_SELECTION) {
      setBannerError(PRINT_SELECT_MAX_MESSAGE)
      return
    }
    setBannerError(null)
    toggleId(id)
  }

  const labelsReady =
    items.length === 0 ||
    items.every((item) => Object.prototype.hasOwnProperty.call(senderLabels, item.id))

  const pageOkIds = items
    .filter((item) => {
      const known = Object.prototype.hasOwnProperty.call(senderLabels, item.id)
      const senderLabel = senderLabels[item.id]
      const isMochu = mochuIdSet.has(item.id)
      const isTargetExcluded = excludedTargetIds.has(item.id)
      return known && senderLabel !== null && !isMochu && !isTargetExcluded
    })
    .map((item) => item.id)

  const pageIdSet = new Set(items.map((item) => item.id))
  const hasSelectionOnPage = selectedIds.some((id) => pageIdSet.has(id))
  const bulkDisabled = resolving || isLoading || selectionBlocked

  const handleSelectAllOk = () => {
    if (bulkDisabled) return
    if (!labelsReady) {
      setBannerError(PRINT_SELECT_LABELS_PENDING_MESSAGE)
      return
    }
    if (pageOkIds.length === 0) {
      setBannerError(PRINT_SELECT_NO_OK_ON_PAGE_MESSAGE)
      return
    }

    const notYetSelected = pageOkIds.filter((id) => !selectedIds.includes(id))
    if (notYetSelected.length === 0) {
      setBannerError(null)
      return
    }
    const room = MAX_PRINT_SELECTION - selectedIds.length
    if (room <= 0) {
      setBannerError(PRINT_SELECT_MAX_MESSAGE)
      return
    }

    const toAdd = notYetSelected.slice(0, room)
    setSelectedIds((prev) => {
      const seen = new Set(prev)
      const next = [...prev]
      for (const id of toAdd) {
        if (seen.has(id)) continue
        if (next.length >= MAX_PRINT_SELECTION) break
        next.push(id)
        seen.add(id)
      }
      return next
    })
    setBannerError(notYetSelected.length > room ? PRINT_SELECT_MAX_MESSAGE : null)
  }

  const handleDeselectPage = () => {
    if (bulkDisabled) return
    setBannerError(null)
    setSelectedIds((prev) => prev.filter((id) => !pageIdSet.has(id)))
  }

  const handleCancel = () => {
    clearDraft()
    clearPrintNengaSelectMode()
    navigate('/addresses')
  }

  const handleProceed = async () => {
    if (selectionBlocked) {
      setBannerError(
        targetError
          ? PRINT_NENGA_TARGET_LOAD_FAILED_MESSAGE
          : mochuError
            ? PRINT_MOCHU_LOAD_FAILED_MESSAGE
            : nengaTargetBlocked
              ? PRINT_NENGA_TARGET_PENDING_MESSAGE
              : sendYearError
                ? PRINT_OPERATION_ERROR_MESSAGE
                : PRINT_SEND_YEAR_PENDING_MESSAGE,
      )
      return
    }
    if (needsMochuGate && (decision?.kind !== 'year' || mochuFetchedYear !== decision.year)) {
      setBannerError(PRINT_SEND_YEAR_PENDING_MESSAGE)
      return
    }
    // 進行直前に喪中 ID を再除外（空 Set＝取得済み 0 件も正しく扱う）
    const withoutMochu = needsMochuGate
      ? selectedIds.filter((id) => !mochuIdSet.has(id))
      : selectedIds
    const proceedIds = needsNengaTargetGate
      ? withoutMochu.filter((id) => !excludedTargetIds.has(id))
      : withoutMochu
    if (proceedIds.length !== selectedIds.length) {
      setSelectedIds(proceedIds)
      const removedForTarget = withoutMochu.length - proceedIds.length
      if (removedForTarget > 0) {
        setTargetPruneMessage(PRINT_NENGA_TARGET_PRUNE_MESSAGE(removedForTarget))
      }
    }
    if (proceedIds.length === 0) {
      setBannerError(PRINT_SELECT_EMPTY_MESSAGE)
      return
    }
    setResolving(true)
    setBannerError(null)
    try {
      const result = await resolvePrintJobItems(proceedIds)
      if (result.items.length === 0) {
        setExcludedAlerts(result.excludedAlerts)
        setBannerError(PRINT_NO_VALID_ITEMS_MESSAGE)
        return
      }
      setExcludedAlerts(result.excludedAlerts)
      navigate('/print/confirm', { state: { items: result.items, excludedAlerts: result.excludedAlerts } })
    } catch (e) {
      const invalid = parseAddressEntriesInvalidError(e)
      if (invalid) {
        removeIds(invalid.entries.map((x) => x.address_entry_id))
        setBannerError(PRINT_RESOLVE_INVALID_MESSAGE)
        return
      }
      console.error('resolve_print_job_items failed:', e)
      setBannerError(PRINT_OPERATION_ERROR_MESSAGE)
    } finally {
      setResolving(false)
    }
  }

  return (
    <div className="print-page">
      <div className="print-page-header">
        <h1 className="print-page-title">印刷対象の選択</h1>
        <p className="print-page-meta">
          選択: {selectedCount} / {MAX_PRINT_SELECTION}
        </p>
      </div>

      <PrintTestPrintBanner visible={isTestPrint} />

      <div className="print-page-toolbar">
        <label className="print-search-label">
          <span>検索</span>
          <input
            type="search"
            value={searchText}
            onChange={(e) => {
              setSearchText(e.target.value)
              setPage(1)
            }}
            placeholder="氏名・住所など"
          />
        </label>
        <div className="print-select-bulk-actions">
          <button
            type="button"
            className="btn btn-label btn-normal"
            onClick={handleSelectAllOk}
            disabled={bulkDisabled || !labelsReady}
          >
            このページのOKを選択
          </button>
          <button
            type="button"
            className="btn btn-label btn-normal"
            onClick={handleDeselectPage}
            disabled={bulkDisabled || !hasSelectionOnPage}
          >
            このページを解除
          </button>
        </div>
      </div>

      {(pruneMessage ||
        targetPruneMessage ||
        bannerError ||
        mochuError ||
        targetError ||
        sendYearError ||
        (excludedAlerts.length > 0 &&
          !bannerError &&
          !mochuError &&
          !targetError &&
          !sendYearError)) && (
        <div className="print-alert" role="status">
          {pruneMessage && <p>{pruneMessage}</p>}
          {targetPruneMessage && <p>{targetPruneMessage}</p>}
          {mochuError && <p>{PRINT_MOCHU_LOAD_FAILED_MESSAGE}</p>}
          {targetError && <p>{PRINT_NENGA_TARGET_LOAD_FAILED_MESSAGE}</p>}
          {sendYearError && !mochuError && !targetError && <p>{PRINT_OPERATION_ERROR_MESSAGE}</p>}
          {bannerError && <p>{bannerError}</p>}
          {!bannerError && !mochuError && !targetError && !sendYearError && excludedAlerts.length > 0 && (
            <p>
              {PRINT_EXCLUDED_BANNER(excludedAlerts.length)}
              <Link to="/addresses">住所録で差出人を紐づけてから再選択 →</Link>
            </p>
          )}
        </div>
      )}

      {error && <p className="print-error">{error}</p>}
      {isLoading && <p className="print-loading">読み込み中…</p>}

      {!isLoading && !error && (
        <table className="print-select-table">
          <thead>
            <tr>
              <th aria-label="選択" />
              <th>氏名</th>
              <th>住所</th>
              <th>差出人（紐づき）</th>
              <th>状態</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const senderLabel = senderLabels[item.id]
              const known = Object.prototype.hasOwnProperty.call(senderLabels, item.id)
              const isMochu = mochuIdSet.has(item.id)
              const isTargetExcluded = excludedTargetIds.has(item.id)
              const senderExcluded = known && senderLabel === null
              const excluded = senderExcluded || isMochu || isTargetExcluded
              const checked = selectedIds.includes(item.id)
              const gatesLoading =
                (needsMochuGate && (mochuLoading || !sendYearReady)) ||
                (needsNengaTargetGate && (targetLoading || targetError))
              const statusLabel = gatesLoading || !known
                ? '確認中'
                : isMochu
                  ? PRINT_MOCHU_STATUS_LABEL
                  : isTargetExcluded
                    ? PRINT_NENGA_TARGET_EXCLUDED_STATUS_LABEL
                    : senderExcluded
                      ? '除外'
                      : 'OK'
              return (
                <tr key={item.id} className={excluded ? 'print-select-row-excluded' : undefined}>
                  <td>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={
                        !checked &&
                        (!known ||
                          excluded ||
                          selectionBlocked ||
                          selectedCount >= MAX_PRINT_SELECTION)
                      }
                      onChange={() => handleToggle(item.id, excluded, known)}
                      aria-label={`${formatDisplayName(item.primaryName, item.coRecipients)} を選択`}
                    />
                  </td>
                  <td>
                    {formatDisplayName(item.primaryName, item.coRecipients)}
                    {item.honorific && item.honorific !== 'なし' ? ` ${item.honorific}` : ''}
                    <div className="print-muted">{formatPostalCode(item.postalCode)}</div>
                  </td>
                  <td>{formatAddressSingleLine(item.address)}</td>
                  <td>{known ? (senderLabel ?? '（未紐づけ）') : '…'}</td>
                  <td>{statusLabel}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      {excludedAlerts.length > 0 && (
        <ul className="print-excluded-list">
          {excludedAlerts.map((a) => {
            const row = items.find((item) => item.id === a.addressEntryId)
            const label = row
              ? formatDisplayName(row.primaryName, row.coRecipients)
              : excludedAlertLabel(a)
            return (
              <li key={a.addressEntryId}>
                {label}: {excludedReasonLabel(a.reason)}
              </li>
            )
          })}
        </ul>
      )}

      <div className="print-page-footer">
        <div className="print-pagination">
          <PaginationControls
            currentPage={currentPage}
            totalPages={totalPages}
            onPrev={() => setPage((p) => Math.max(1, p - 1))}
            onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
          />
        </div>
        <div className="print-page-actions">
          <button type="button" className="btn btn-label btn-normal" onClick={handleCancel}>
            キャンセル
          </button>
          <button
            type="button"
            className="btn btn-label btn-primary print-primary-button"
            onClick={handleProceed}
            disabled={resolving || selectedCount === 0 || selectionBlocked}
          >
            {resolving ? '確認中…' : '確認へ進む →'}
          </button>
        </div>
      </div>
    </div>
  )
}
