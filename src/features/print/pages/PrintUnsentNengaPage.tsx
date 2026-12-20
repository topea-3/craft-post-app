import { useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Link, useNavigate } from 'react-router-dom'
import { PaginationControls } from '../../../components/PaginationControls'
import {
  formatAddressSingleLine,
  formatDisplayName,
  formatPostalCode,
} from '../../address/types'
import {
  disableNengaSendTargets,
  enableNengaSendTargets,
  listUnsentNengaFromReceipts,
  resolvePrintJobItems,
} from '../api'
import { clearPrintJobDraft } from '../hooks/usePrintJobDraft'
import {
  clearPrintNengaSelectMode,
  readPrintJobDraftIdsUntruncated,
  readPrintNengaSelectMode,
  writePrintJobDraftIds,
} from '../hooks/usePrintNengaSelectMode'
import { usePrintPostcardType } from '../hooks/usePrintPostcardType'
import { useSendYearDecision } from '../hooks/useSendYearDecision'
import {
  PRINT_MOCHU_STATUS_LABEL,
  PRINT_NENGA_TARGET_EXCLUDED_STATUS_LABEL,
  PRINT_NO_VALID_ITEMS_MESSAGE,
  PRINT_OPERATION_ERROR_MESSAGE,
  PRINT_RESOLVE_INVALID_MESSAGE,
  PRINT_SELECT_EMPTY_MESSAGE,
  PRINT_SELECT_MAX_MESSAGE,
  PRINT_UNSENT_NENGA_EMPTY_MESSAGE,
  PRINT_UNSENT_NENGA_EXCLUDED_BANNER,
  PRINT_UNSENT_NENGA_LOAD_FAILED_MESSAGE,
  PRINT_UNSENT_NENGA_NONE_CREATABLE_MESSAGE,
  PRINT_UNSENT_NENGA_TARGET_UPDATE_FAILED_MESSAGE,
  PRINT_UNSENT_NENGA_TOO_MANY_MESSAGE,
} from '../messages'
import {
  excludedAlertLabel,
  excludedReasonLabel,
  MAX_PRINT_SELECTION,
  parseAddressEntriesInvalidError,
  type ExcludedAlert,
  type UnsentNengaFromReceiptItem,
} from '../types'

const PAGE_SIZE = 20

type RowState = UnsentNengaFromReceiptItem

function isCreatable(row: RowState): boolean {
  return row.nengaSendTarget && !row.previousYearMochu && row.senderLabel != null
}

function statusLabel(row: RowState): string {
  if (row.previousYearMochu) return PRINT_MOCHU_STATUS_LABEL
  if (!row.nengaSendTarget) return PRINT_NENGA_TARGET_EXCLUDED_STATUS_LABEL
  if (row.senderLabel == null) return '除外'
  return 'OK'
}

async function confirmTargetFlag(id: string, expectedTarget: boolean): Promise<boolean> {
  try {
    const entry = await invoke<{ archived: boolean; nenga_send_target: boolean }>(
      'get_address_entry',
      { id },
    )
    return !entry.archived && entry.nenga_send_target === expectedTarget
  } catch {
    return false
  }
}

export function PrintUnsentNengaPage() {
  const navigate = useNavigate()
  const { postcardType } = usePrintPostcardType()
  const { decision, error: sendYearError } = useSendYearDecision(postcardType)
  const headerCheckRef = useRef<HTMLInputElement>(null)
  const requestIdsRef = useRef<Record<string, number>>({})
  const rowsRef = useRef<RowState[]>([])

  const [year, setYear] = useState<number | null>(null)
  const [rows, setRows] = useState<RowState[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [bannerError, setBannerError] = useState<string | null>(null)
  const [excludedAlerts, setExcludedAlerts] = useState<ExcludedAlert[]>([])
  const [updatingIds, setUpdatingIds] = useState<Set<string>>(() => new Set())
  const [resolving, setResolving] = useState(false)

  rowsRef.current = rows

  const creatableIds = useMemo(() => rows.filter(isCreatable).map((row) => row.id), [rows])
  const selectedCount = selectedIds.length
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const allCreatableSelected =
    creatableIds.length > 0 && creatableIds.every((id) => selectedIds.includes(id))
  const someCreatableSelected = creatableIds.some((id) => selectedIds.includes(id))
  const hasExcludedRows = rows.some(
    (row) => row.senderLabel == null || row.previousYearMochu || !row.nengaSendTarget,
  )

  useEffect(() => {
    if (headerCheckRef.current) {
      headerCheckRef.current.indeterminate = someCreatableSelected && !allCreatableSelected
    }
  }, [allCreatableSelected, someCreatableSelected])

  useEffect(() => {
    if (postcardType !== 'nenga' || readPrintNengaSelectMode() !== 'unsent') {
      navigate('/print/type', { replace: true })
      return
    }
    if (sendYearError) {
      navigate('/print/type', { replace: true })
      return
    }
    if (decision == null) return
    if (decision.kind !== 'year') {
      navigate('/print/type', { replace: true })
      return
    }

    let cancelled = false
    ;(async () => {
      setLoading(true)
      setLoadError(null)
      try {
        const result = await listUnsentNengaFromReceipts()
        if (cancelled) return
        const draftIds = readPrintJobDraftIdsUntruncated()
        const nextSelected =
          draftIds.length > 0
            ? draftIds.filter((id) => result.items.some((item) => item.id === id && isCreatable(item)))
            : result.items.filter(isCreatable).map((item) => item.id)
        setYear(result.year)
        setRows(result.items)
        setSelectedIds(nextSelected)
        setPage(1)
      } catch (e) {
        if (cancelled) return
        const message = typeof e === 'string' ? e : String(e ?? '')
        if (message.includes('出し忘れ分の作成は、年賀状の送付年が決まる期間だけ使えます。')) {
          navigate('/print/type', { replace: true })
          return
        }
        if (message.includes(PRINT_UNSENT_NENGA_TOO_MANY_MESSAGE)) {
          setLoadError(PRINT_UNSENT_NENGA_TOO_MANY_MESSAGE)
          setRows([])
          setSelectedIds([])
          return
        }
        console.error('list_unsent_nenga_from_receipts failed:', e)
        setLoadError(PRINT_UNSENT_NENGA_LOAD_FAILED_MESSAGE)
        setRows([])
        setSelectedIds([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [decision, navigate, postcardType, sendYearError])

  const handleCancel = () => {
    clearPrintJobDraft()
    clearPrintNengaSelectMode()
    navigate('/addresses')
  }

  const handleToggleCreate = (id: string) => {
    if (loading || loadError) return
    const row = rows.find((item) => item.id === id)
    if (!row || !isCreatable(row)) return
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
    setBannerError(null)
  }

  const handleToggleAllCreatable = () => {
    if (loading || loadError) return
    if (allCreatableSelected) {
      setSelectedIds((prev) => prev.filter((id) => !creatableIds.includes(id)))
      return
    }
    setSelectedIds(creatableIds)
  }

  const applyTargetSuccess = (id: string, nengaSendTarget: boolean) => {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, nengaSendTarget } : row)),
    )
    const current = rowsRef.current.find((row) => row.id === id)
    if (!current) {
      setSelectedIds((prev) => prev.filter((x) => x !== id))
      return
    }
    const nextRow = { ...current, nengaSendTarget }
    setSelectedIds((prev) => {
      if (isCreatable(nextRow)) {
        return prev.includes(id) ? prev : [...prev, id]
      }
      return prev.filter((x) => x !== id)
    })
  }

  const handleToggleTargetOff = async (id: string, nextExcluded: boolean) => {
    if (loading || loadError) return
    const current = rowsRef.current.find((row) => row.id === id)
    if (!current) return
    const previousTarget = current.nengaSendTarget
    const requestId = (requestIdsRef.current[id] ?? 0) + 1
    requestIdsRef.current[id] = requestId

    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, nengaSendTarget: !nextExcluded } : row)),
    )
    setUpdatingIds((prev) => new Set(prev).add(id))
    setBannerError(null)

    try {
      const result = nextExcluded
        ? await disableNengaSendTargets([id])
        : await enableNengaSendTargets([id])
      if (requestIdsRef.current[id] !== requestId) return
      const expectedTarget = !nextExcluded
      let ok = result.updated_count > 0
      if (!ok && result.skipped_count > 0) {
        ok = await confirmTargetFlag(id, expectedTarget)
      }
      if (requestIdsRef.current[id] !== requestId) return
      if (!ok) {
        setRows((prev) =>
          prev.map((row) => (row.id === id ? { ...row, nengaSendTarget: previousTarget } : row)),
        )
        setBannerError(PRINT_UNSENT_NENGA_TARGET_UPDATE_FAILED_MESSAGE)
        return
      }
      applyTargetSuccess(id, expectedTarget)
    } catch (e) {
      if (requestIdsRef.current[id] !== requestId) return
      console.error('nenga send target toggle failed:', e)
      setRows((prev) =>
        prev.map((row) => (row.id === id ? { ...row, nengaSendTarget: previousTarget } : row)),
      )
      setBannerError(PRINT_UNSENT_NENGA_TARGET_UPDATE_FAILED_MESSAGE)
    } finally {
      if (requestIdsRef.current[id] === requestId) {
        setUpdatingIds((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      }
    }
  }

  const creatableSelectedIds = selectedIds.filter((id) => {
    const row = rows.find((item) => item.id === id)
    return row != null && isCreatable(row)
  })

  const handleProceed = async () => {
    if (loading || loadError || updatingIds.size > 0) return
    if (creatableSelectedIds.length === 0) {
      setBannerError(PRINT_SELECT_EMPTY_MESSAGE)
      return
    }
    if (creatableSelectedIds.length > MAX_PRINT_SELECTION) {
      setBannerError(PRINT_SELECT_MAX_MESSAGE)
      return
    }
    setResolving(true)
    setBannerError(null)
    try {
      const result = await resolvePrintJobItems(creatableSelectedIds)
      if (result.items.length === 0) {
        setExcludedAlerts(result.excludedAlerts)
        setBannerError(PRINT_NO_VALID_ITEMS_MESSAGE)
        return
      }
      writePrintJobDraftIds(creatableSelectedIds)
      setExcludedAlerts(result.excludedAlerts)
      navigate('/print/confirm', {
        state: { items: result.items, excludedAlerts: result.excludedAlerts },
      })
    } catch (e) {
      const invalid = parseAddressEntriesInvalidError(e)
      if (invalid) {
        const invalidIds = new Set(invalid.entries.map((x) => x.address_entry_id))
        setSelectedIds((prev) => prev.filter((id) => !invalidIds.has(id)))
        setBannerError(PRINT_RESOLVE_INVALID_MESSAGE)
        return
      }
      console.error('resolve_print_job_items failed:', e)
      setBannerError(PRINT_OPERATION_ERROR_MESSAGE)
    } finally {
      setResolving(false)
    }
  }

  const proceedDisabled =
    resolving ||
    loading ||
    updatingIds.size > 0 ||
    Boolean(loadError) ||
    creatableSelectedIds.length === 0 ||
    creatableSelectedIds.length > MAX_PRINT_SELECTION

  return (
    <div className="print-page">
      <div className="print-page-header">
        <h1 className="print-page-title">出し忘れ分の作成</h1>
        <p className="print-page-meta">
          選択: {selectedCount} / {MAX_PRINT_SELECTION}
        </p>
      </div>

      {year != null ? (
        <>
          <p>送付年 {year}</p>
          <p>
            {year} 年の年賀状を受け取り、まだ {year} 年の年賀状を送っていない宛名です。12
            月に登録した年賀状受取は、この一覧に出ません。
          </p>
        </>
      ) : null}

      {(bannerError ||
        loadError ||
        hasExcludedRows ||
        excludedAlerts.length > 0 ||
        creatableSelectedIds.length > MAX_PRINT_SELECTION) && (
        <div className="print-alert" role="status">
          {loadError && <p>{loadError}</p>}
          {bannerError && <p>{bannerError}</p>}
          {creatableSelectedIds.length > MAX_PRINT_SELECTION && !bannerError ? (
            <p>{PRINT_SELECT_MAX_MESSAGE}</p>
          ) : null}
          {!loadError && hasExcludedRows ? (
            <p>
              {PRINT_UNSENT_NENGA_EXCLUDED_BANNER}
              <Link to="/addresses">住所録で差出人を紐づけてから再選択 →</Link>
            </p>
          ) : null}
        </div>
      )}

      {loading && <p className="print-loading">読み込み中…</p>}

      {!loading && !loadError && rows.length === 0 ? (
        <p>{PRINT_UNSENT_NENGA_EMPTY_MESSAGE}</p>
      ) : null}

      {!loading && !loadError && rows.length > 0 && creatableIds.length === 0 ? (
        <p>{PRINT_UNSENT_NENGA_NONE_CREATABLE_MESSAGE}</p>
      ) : null}

      {!loading && !loadError && rows.length > 0 && (
        <table className="print-select-table">
          <thead>
            <tr>
              <th>
                <input
                  ref={headerCheckRef}
                  type="checkbox"
                  checked={allCreatableSelected}
                  disabled={creatableIds.length === 0 || updatingIds.size > 0 || resolving}
                  onChange={handleToggleAllCreatable}
                  aria-label="作成できる宛名をすべて選択"
                />
              </th>
              <th>対象外</th>
              <th>氏名</th>
              <th>住所</th>
              <th>差出人</th>
              <th>状態</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => {
              const creatable = isCreatable(row)
              const checked = selectedIds.includes(row.id)
              const updating = updatingIds.has(row.id)
              return (
                <tr key={row.id} className={creatable ? undefined : 'print-select-row-excluded'}>
                  <td>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!creatable || updating || resolving}
                      onChange={() => handleToggleCreate(row.id)}
                      aria-label={`${formatDisplayName(row.primaryName, row.coRecipients)} を選択`}
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      checked={!row.nengaSendTarget}
                      disabled={updating || resolving}
                      onChange={(e) => {
                        void handleToggleTargetOff(row.id, e.target.checked)
                      }}
                      aria-label="年賀状送付対象外"
                    />
                  </td>
                  <td>
                    {formatDisplayName(row.primaryName, row.coRecipients)}
                    {row.honorific && row.honorific !== 'なし' ? ` ${row.honorific}` : ''}
                    <div className="print-muted">{formatPostalCode(row.postalCode)}</div>
                  </td>
                  <td>{formatAddressSingleLine(row.address)}</td>
                  <td>{row.senderLabel ?? '（未紐づけ）'}</td>
                  <td>{statusLabel(row)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      {excludedAlerts.length > 0 && (
        <ul className="print-excluded-list">
          {excludedAlerts.map((alert) => {
            const row = rows.find((item) => item.id === alert.addressEntryId)
            const label = row
              ? formatDisplayName(row.primaryName, row.coRecipients)
              : excludedAlertLabel(alert)
            return (
              <li key={alert.addressEntryId}>
                {label}: {excludedReasonLabel(alert.reason)}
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
            onClick={() => {
              void handleProceed()
            }}
            disabled={proceedDisabled}
          >
            {resolving ? '確認中…' : '確認へ進む →'}
          </button>
        </div>
      </div>
    </div>
  )
}
