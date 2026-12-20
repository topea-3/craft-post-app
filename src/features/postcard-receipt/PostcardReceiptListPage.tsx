import { useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Link, useNavigate } from 'react-router-dom'
import { PaginationControls } from '../../components/PaginationControls'
import { Button } from '../../components/ui/Button'
import { IconButton } from '../../components/ui/IconButton'
import { IconEdit, IconFilter, IconPlus, IconSpinner, IconTrash } from '../../components/ui/icons'
import { clampPage, totalPagesFor } from '../../lib/pagination'
import type { AddressEntryListItem } from '../address/types'
import { AddressEntrySelectDialog } from '../sender/AddressEntrySelectDialog'
import { POSTCARD_RECEIPT_OPERATION_ERROR_MESSAGE } from './messages'
import { useConfirm } from '../../components/ui/confirmDialogContext'
import { usePostcardReceiptList } from './usePostcardReceiptList'
import {
  POSTCARD_RECEIPT_CATEGORY_OPTIONS,
  buildYearOptions,
  categoryLabel,
  formatAddressEntryLabel,
  formatMemoSnippet,
  formatReceivedAt,
  resolveSenderDisplayName,
} from './types'

const PAGE_SIZE = 20

export function PostcardReceiptListPage() {
  const confirm = useConfirm()
  const navigate = useNavigate()
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [year, setYear] = useState('')
  const [category, setCategory] = useState('')
  const [addressEntryId, setAddressEntryId] = useState<string | null>(null)
  const [addressFilterLabel, setAddressFilterLabel] = useState<string | null>(null)
  const [isAddressDialogOpen, setAddressDialogOpen] = useState(false)
  const [page, setPage] = useState(1)
  const [availableYears, setAvailableYears] = useState<number[]>([])
  const [yearsReloadToken, setYearsReloadToken] = useState(0)
  const [yearsFetchStatus, setYearsFetchStatus] = useState<'idle' | 'ok' | 'error'>('idle')
  const [yearsError, setYearsError] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const isDeletingRef = useRef(false)
  const cancelledRef = useRef(false)

  const { items, total, isLoading, error, settledSearchText, reload } = usePostcardReceiptList({
    searchText,
    year,
    category,
    addressEntryId,
    page,
    pageSize: PAGE_SIZE,
    onPageChange: setPage,
  })

  useEffect(() => {
    cancelledRef.current = false
    return () => {
      cancelledRef.current = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const years = await invoke<number[]>('list_postcard_receipt_years')
        if (cancelled) return
        setAvailableYears(years)
        setYearsError(null)
        setYearsFetchStatus('ok')
      } catch (e) {
        console.error('Failed to load postcard receipt years:', e)
        if (!cancelled) {
          setYearsError(POSTCARD_RECEIPT_OPERATION_ERROR_MESSAGE)
          setYearsFetchStatus('error')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [yearsReloadToken])

  const yearOptions = useMemo(() => buildYearOptions(availableYears), [availableYears])

  // 年度一覧の取得成功後にのみ、選択中の年度が候補から消えたら条件をクリア
  useEffect(() => {
    if (yearsFetchStatus !== 'ok') return
    if (!year) return
    const stillSelectable = yearOptions.some((option) => option.value === year)
    if (!stillSelectable) {
      setYear('')
      setPage(1)
    }
  }, [yearOptions, year, yearsFetchStatus])

  const reloadYears = () => setYearsReloadToken((t) => t + 1)

  const totalPages = totalPagesFor(total, PAGE_SIZE)
  const currentPage = clampPage(page, total, PAGE_SIZE)
  // 空状態は debounce 確定後の条件と揃える
  const isFiltering =
    settledSearchText.trim().length > 0 ||
    year !== '' ||
    category !== '' ||
    addressEntryId !== null
  const isNoData = !isFiltering && total === 0
  const isNoSearchResult = isFiltering && total === 0
  const hasItems = total > 0
  const isBusy = deletingId !== null

  const handleClearFilters = () => {
    setSearchText('')
    setYear('')
    setCategory('')
    setAddressEntryId(null)
    setAddressFilterLabel(null)
    setPage(1)
  }

  const handleSelectAddressFilter = (item: AddressEntryListItem) => {
    setAddressEntryId(item.id)
    setAddressFilterLabel(
      formatAddressEntryLabel(item.primaryName, item.coRecipients, item.honorific),
    )
    setAddressDialogOpen(false)
    setPage(1)
  }

  const handleDelete = (id: string) => {
    if (isDeletingRef.current) return
    isDeletingRef.current = true
    ;(async () => {
      try {
        const confirmed = await confirm('この受取履歴を削除しますか？一覧からは非表示になります。')
        if (!confirmed) return
        if (cancelledRef.current) return
        setDeletingId(id)
        await invoke('delete_postcard_receipt', { id })
        if (cancelledRef.current) return
        reload()
        reloadYears()
      } catch (deleteError) {
        if (cancelledRef.current) return
        console.error('Failed to delete postcard receipt:', deleteError)
        alert(POSTCARD_RECEIPT_OPERATION_ERROR_MESSAGE)
      } finally {
        isDeletingRef.current = false
        if (!cancelledRef.current) {
          setDeletingId(null)
        }
      }
    })()
  }

  return (
    <div className="address-list-container">
      <div className="address-list-header">
        <h1 className="address-list-title">受取履歴一覧</h1>
        <div className="address-list-header-actions">
          <IconButton
            label={
              isFilterOpen
                ? 'フィルタを閉じる'
                : isFiltering
                  ? 'フィルタを開く（絞り込み中）'
                  : 'フィルタを開く'
            }
            aria-expanded={isFilterOpen}
            aria-controls="postcard-receipt-list-filter"
            className={isFilterOpen || isFiltering ? 'is-active' : undefined}
            onClick={() => setIsFilterOpen((open) => !open)}
            disabled={isBusy}
          >
            <IconFilter />
          </IconButton>
          <IconButton
            label="新規作成"
            variant="primary"
            onClick={() => navigate('/receipts/new')}
            disabled={isBusy}
          >
            <IconPlus />
          </IconButton>
        </div>
      </div>

      <div
        className="address-list-filter"
        id="postcard-receipt-list-filter"
        hidden={!isFilterOpen}
      >
          <label className="address-list-filter-label">
            <span>検索</span>
            <input
              type="text"
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value)
              }}
              placeholder="表示名・メモで検索"
              className="address-list-filter-input"
              disabled={isBusy}
            />
          </label>

          <label className="address-list-filter-label">
            <span>受取年</span>
            <select
              value={year}
              onChange={(e) => {
                setYear(e.target.value)
                setPage(1)
              }}
              disabled={isBusy}
              aria-label="受取年"
            >
              {yearOptions.map((option) => (
                <option key={option.value || 'all'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="address-list-filter-label">
            <span>種別</span>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value)
                setPage(1)
              }}
              disabled={isBusy}
            >
              <option value="">全種別</option>
              {POSTCARD_RECEIPT_CATEGORY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <div className="address-list-filter-label">
            <span>相手</span>
            <button type="button" onClick={() => setAddressDialogOpen(true)} disabled={isBusy}>
              相手を選択
            </button>
            {addressFilterLabel ? (
              <p>
                選択中: {addressFilterLabel}
                <button
                  type="button"
                  onClick={() => {
                    setAddressEntryId(null)
                    setAddressFilterLabel(null)
                    setPage(1)
                  }}
                  disabled={isBusy}
                >
                  クリア
                </button>
              </p>
            ) : null}
          </div>

          <div className="address-list-filter-actions">
            <Button type="button" onClick={handleClearFilters} disabled={!isFiltering || isBusy}>
              条件クリア
            </Button>
          </div>
      </div>

      {isLoading ? <p className="address-list-loading">読み込み中です…</p> : null}
      {error ? <p className="address-list-error">一覧の取得に失敗しました: {error}</p> : null}
      {yearsError ? (
        <p className="address-list-error">受取年の取得に失敗しました: {yearsError}</p>
      ) : null}

      {!isLoading && !error && isNoData ? (
        <div className="address-list-empty">
          <p>まだ受取履歴が登録されていません。</p>
          <Button
            type="button"
            variant="primary"
            onClick={() => navigate('/receipts/new')}
            disabled={isBusy}
          >
            新規作成
          </Button>
        </div>
      ) : null}

      {!isLoading && !error && isNoSearchResult ? (
        <div className="address-list-no-results">
          <p>該当する受取履歴が見つかりませんでした。</p>
          <button type="button" onClick={handleClearFilters} disabled={isBusy}>
            条件クリア
          </button>
        </div>
      ) : null}

      {!isLoading && !error && hasItems ? (
        <>
          <table className="address-list-table" aria-label="受取履歴一覧テーブル">
            <thead>
              <tr>
                <th scope="col">受取日</th>
                <th scope="col">種別</th>
                <th scope="col">送り主</th>
                <th scope="col">メモ（抜粋）</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const senderName = resolveSenderDisplayName(item)
                const memo = formatMemoSnippet(item.memo)
                return (
                  <tr key={item.id} className="address-list-row">
                    <td>{formatReceivedAt(item.receivedAt)}</td>
                    <td>{categoryLabel(item.category)}</td>
                    <td>
                      <Link to={`/receipts/${item.id}`} className="address-list-name">
                        {senderName}
                      </Link>
                    </td>
                    <td className="address-list-memo" title={item.memo ?? ''}>
                      {memo.text}
                      {memo.truncated ? '…' : ''}
                    </td>
                    <td className="address-list-actions">
                      <IconButton
                        label="編集"
                        onClick={() => navigate(`/receipts/${item.id}/edit`)}
                        disabled={isBusy}
                      >
                        <IconEdit />
                      </IconButton>
                      <IconButton
                        label={deletingId === item.id ? '削除中…' : '削除'}
                        className={deletingId === item.id ? 'is-busy' : undefined}
                        aria-busy={deletingId === item.id}
                        onClick={() => handleDelete(item.id)}
                        disabled={isBusy}
                      >
                        {deletingId === item.id ? <IconSpinner /> : <IconTrash />}
                      </IconButton>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <PaginationControls
            currentPage={currentPage}
            totalPages={totalPages}
            onPrev={() => setPage((prev) => Math.max(1, prev - 1))}
            onNext={() => setPage((prev) => Math.min(totalPages, prev + 1))}
          />
        </>
      ) : null}

      {isAddressDialogOpen ? (
        <AddressEntrySelectDialog
          isOpen={isAddressDialogOpen}
          onClose={() => setAddressDialogOpen(false)}
          onSelect={handleSelectAddressFilter}
        />
      ) : null}
    </div>
  )
}
