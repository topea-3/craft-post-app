import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { PrintUnsentNengaPage } from './PrintUnsentNengaPage'
import { PrintConfirmPage } from './PrintConfirmPage'
import {
  PRINT_SELECT_MAX_MESSAGE,
  PRINT_UNSENT_NENGA_EMPTY_MESSAGE,
  PRINT_UNSENT_NENGA_LOAD_FAILED_MESSAGE,
  PRINT_UNSENT_NENGA_TOO_MANY_MESSAGE,
} from '../messages'
import type { UnsentNengaFromReceiptItemDto } from '../types'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}))

const invokeMock = vi.mocked(invoke)

function item(
  id: string,
  last: string,
  overrides: Partial<UnsentNengaFromReceiptItemDto> = {},
): UnsentNengaFromReceiptItemDto {
  return {
    id,
    primary_name: { last, first: '太郎', kana_last: null, kana_first: null },
    co_recipients: [],
    honorific: '様',
    postal_code: '1000001',
    address: { prefecture: '東京都', city: '千代田区', street: '1-1', building: null },
    nenga_send_target: true,
    previous_year_mochu: false,
    sender_label: '自宅',
    ...overrides,
  }
}

function renderUnsent() {
  sessionStorage.setItem('printPostcardType', 'nenga')
  sessionStorage.setItem('printNengaSelectMode', 'unsent')
  return render(
    <MemoryRouter initialEntries={['/print/unsent-nenga']}>
      <Routes>
        <Route path="/print/unsent-nenga" element={<PrintUnsentNengaPage />} />
        <Route path="/print/type" element={<div>種別選択</div>} />
        <Route path="/print/confirm" element={<PrintConfirmPage />} />
        <Route path="/print/select" element={<div>通常選択</div>} />
        <Route path="/addresses" element={<div>住所録</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('PrintUnsentNengaPage', () => {
  beforeEach(() => {
    sessionStorage.clear()
    invokeMock.mockReset()
  })

  it('checks only creatable rows by default and blocks excluded rows', async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      if (cmd === 'list_unsent_nenga_from_receipts') {
        return {
          year: 2026,
          items: [
            item('ok', '山田'),
            item('off', '佐藤', { nenga_send_target: false }),
            item('mochu', '高橋', { previous_year_mochu: true }),
            item('none', '伊藤', { sender_label: null }),
          ],
        }
      }
      throw new Error(`unexpected command ${cmd}`)
    })
    renderUnsent()
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).toBeChecked()
    })
    expect(screen.getByRole('checkbox', { name: '佐藤 太郎 を選択' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: '高橋 太郎 を選択' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: '伊藤 太郎 を選択' })).toBeDisabled()
    expect(screen.getAllByText('対象外').length).toBeGreaterThan(1)
    expect(screen.getByText('喪中')).toBeInTheDocument()
    expect(screen.getByText('除外')).toBeInTheDocument()
  })

  it('can turn 対象外 off and back on', async () => {
    const user = userEvent.setup()
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      if (cmd === 'list_unsent_nenga_from_receipts') {
        return { year: 2026, items: [item('off', '佐藤', { nenga_send_target: false })] }
      }
      if (cmd === 'enable_nenga_send_targets') {
        expect((args as { ids: string[] }).ids).toEqual(['off'])
        return { updated_count: 1, skipped_count: 0 }
      }
      if (cmd === 'disable_nenga_send_targets') {
        return { updated_count: 1, skipped_count: 0 }
      }
      throw new Error(`unexpected command ${cmd}`)
    })
    renderUnsent()
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '年賀状送付対象外' })).toBeChecked()
    })
    await user.click(screen.getByRole('checkbox', { name: '年賀状送付対象外' }))
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '佐藤 太郎 を選択' })).toBeChecked()
    })
    await user.click(screen.getByRole('checkbox', { name: '年賀状送付対象外' }))
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '佐藤 太郎 を選択' })).not.toBeChecked()
      expect(screen.getByRole('checkbox', { name: '佐藤 太郎 を選択' })).toBeDisabled()
    })
  })

  it('does not proceed with 201 checks and restores draft selection on reentry', async () => {
    const items = Array.from({ length: 201 }, (_, i) => item(`id-${i}`, `宛名${i}`))
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      if (cmd === 'list_unsent_nenga_from_receipts') return { year: 2026, items }
      throw new Error(`unexpected command ${cmd}`)
    })
    const { unmount } = renderUnsent()
    await waitFor(() => {
      expect(screen.getByText(/選択: 201 \/ 200/)).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: '確認へ進む →' })).toBeDisabled()
    expect(screen.getByText(PRINT_SELECT_MAX_MESSAGE)).toBeInTheDocument()
    unmount()

    sessionStorage.setItem('printPostcardType', 'nenga')
    sessionStorage.setItem('printNengaSelectMode', 'unsent')
    sessionStorage.setItem('printJobDraft', JSON.stringify({ addressEntryIds: ['id-0', 'id-2'] }))
    render(
      <MemoryRouter initialEntries={['/print/unsent-nenga']}>
        <Routes>
          <Route path="/print/unsent-nenga" element={<PrintUnsentNengaPage />} />
          <Route path="/print/type" element={<div>種別選択</div>} />
        </Routes>
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '宛名0 太郎 を選択' })).toBeChecked()
    })
    expect(screen.getByRole('checkbox', { name: '宛名1 太郎 を選択' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: '宛名2 太郎 を選択' })).toBeChecked()
  })

  it('does not resolve print items while a 対象外 toggle is in flight', async () => {
    const user = userEvent.setup()
    let releaseDisable = () => {}
    const disableGate = new Promise<void>((resolve) => {
      releaseDisable = () => {
        resolve()
      }
    })
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      if (cmd === 'list_unsent_nenga_from_receipts') {
        return { year: 2026, items: [item('ok', '山田')] }
      }
      if (cmd === 'disable_nenga_send_targets') {
        await disableGate
        return { updated_count: 1, skipped_count: 0 }
      }
      if (cmd === 'resolve_print_job_items') {
        throw new Error('resolve_print_job_items must not run during toggle')
      }
      throw new Error(`unexpected command ${cmd}`)
    })
    renderUnsent()
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).toBeChecked()
    })
    await user.click(screen.getByRole('checkbox', { name: '年賀状送付対象外' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '確認へ進む →' })).toBeDisabled()
    })
    await user.click(screen.getByRole('button', { name: '確認へ進む →' }))
    expect(invokeMock.mock.calls.some(([cmd]) => cmd === 'resolve_print_job_items')).toBe(false)
    releaseDisable()
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).not.toBeChecked()
    })
  })

  it('shows the 2000 creatable validation message', async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      if (cmd === 'list_unsent_nenga_from_receipts') {
        throw PRINT_UNSENT_NENGA_TOO_MANY_MESSAGE
      }
      throw new Error(`unexpected command ${cmd}`)
    })
    renderUnsent()
    await waitFor(() => {
      expect(screen.getByText(PRINT_UNSENT_NENGA_TOO_MANY_MESSAGE)).toBeInTheDocument()
    })
    expect(screen.queryByText(PRINT_UNSENT_NENGA_LOAD_FAILED_MESSAGE)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '確認へ進む →' })).toBeDisabled()
  })

  it('blocks proceed when the list fails and shows empty state', async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      if (cmd === 'list_unsent_nenga_from_receipts') throw new Error('list failed')
      throw new Error(`unexpected command ${cmd}`)
    })
    renderUnsent()
    await waitFor(() => {
      expect(screen.getByText(PRINT_UNSENT_NENGA_LOAD_FAILED_MESSAGE)).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: '確認へ進む →' })).toBeDisabled()
  })

  it('shows empty message when there are no candidates', async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      if (cmd === 'list_unsent_nenga_from_receipts') return { year: 2026, items: [] }
      throw new Error(`unexpected command ${cmd}`)
    })
    renderUnsent()
    await waitFor(() => {
      expect(screen.getByText(PRINT_UNSENT_NENGA_EMPTY_MESSAGE)).toBeInTheDocument()
    })
  })

  it('returns from confirm to the unsent page while mode is unsent', async () => {
    sessionStorage.setItem('printPostcardType', 'nenga')
    sessionStorage.setItem('printNengaSelectMode', 'unsent')
    sessionStorage.setItem('printJobDraft', JSON.stringify({ addressEntryIds: ['ok'] }))
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      throw new Error(`unexpected command ${cmd}`)
    })
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/print/confirm',
            state: {
              items: [
                {
                  address: {
                    addressEntryId: 'ok',
                    postalCode: '1000001',
                    addressLine1: '東京都千代田区',
                    addressLine2: '',
                    addressLine3: '',
                    primaryLast: '山田',
                    primaryFirst: '太郎',
                    coRecipients: [],
                    honorificPrint: '様',
                  },
                  sender: {
                    senderEntryId: 's1',
                    postalCode: '1000001',
                    addressLine1: '東京都',
                    addressLine2: '',
                    addressLine3: '',
                    primaryLast: '山田',
                    primaryFirst: '太郎',
                    coRecipients: [],
                  },
                  layerVisibility: {},
                },
              ],
              excludedAlerts: [],
            },
          },
        ]}
      >
        <Routes>
          <Route path="/print/confirm" element={<PrintConfirmPage />} />
          <Route path="/print/unsent-nenga" element={<div>出し忘れ選択</div>} />
          <Route path="/print/select" element={<div>通常選択</div>} />
        </Routes>
      </MemoryRouter>,
    )
    await userEvent.setup().click(screen.getByRole('button', { name: '戻る' }))
    expect(screen.getByText('出し忘れ選択')).toBeInTheDocument()
  })
})
