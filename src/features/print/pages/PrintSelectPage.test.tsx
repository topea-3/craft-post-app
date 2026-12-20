import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { PrintSelectPage } from './PrintSelectPage'
import type { AddressEntryDto } from '../../address/types'
import {
  PRINT_SELECT_LABELS_PENDING_MESSAGE,
  PRINT_SELECT_NO_OK_ON_PAGE_MESSAGE,
} from '../messages'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}))

const invokeMock = vi.mocked(invoke)

function addressDto(id: string, last: string): AddressEntryDto {
  return {
    id,
    primary_name: { last, first: '太郎', kana_last: null, kana_first: null },
    co_recipients: [],
    honorific: '様',
    postal_code: '1000001',
    address: {
      prefecture: '東京都',
      city: '千代田区',
      street: '1-1',
      building: null,
    },
    memo: null,
    nenga_send_target: true,
    archived: false,
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
  }
}

describe('PrintSelectPage bulk selection', () => {
  beforeEach(() => {
    sessionStorage.clear()
    invokeMock.mockReset()
  })

  it('selects only OK rows on the current page and clears only that page', async () => {
    const user = userEvent.setup()
    sessionStorage.setItem(
      'printJobDraft',
      JSON.stringify({ addressEntryIds: ['other-page'] }),
    )

    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'resolve_send_year') {
        return { kind: 'test_print', year: null }
      }
      if (cmd === 'list_mochu_receipt_address_entry_ids') {
        return []
      }
      if (cmd === 'list_nenga_send_excluded_address_entry_ids') {
        return []
      }
      if (cmd === 'search_address_entries') {
        return {
          items: [addressDto('a1', '山田'), addressDto('a2', '佐藤'), addressDto('a3', '鈴木')],
          total: 3,
        }
      }
      if (cmd === 'get_sender_id_by_address_entry_id') {
        const { addressEntryId } = args as { addressEntryId: string }
        if (addressEntryId === 'a3') return null
        return `sender-${addressEntryId}`
      }
      if (cmd === 'get_sender_entry') {
        const { id } = args as { id: string }
        return { label: id, archived: false }
      }
      if (cmd === 'filter_active_address_entry_ids') {
        return (args as { addressEntryIds: string[] }).addressEntryIds
      }
      throw new Error(`unexpected command ${cmd}`)
    })

    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.getByText('（未紐づけ）')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'このページのOKを選択' }))

    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).toBeChecked()
      expect(screen.getByRole('checkbox', { name: '佐藤 太郎 を選択' })).toBeChecked()
      expect(screen.getByRole('checkbox', { name: '鈴木 太郎 を選択' })).not.toBeChecked()
    })
    expect(screen.getByText(/選択: 3 \/ /)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'このページを解除' }))
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).not.toBeChecked()
      expect(screen.getByRole('checkbox', { name: '佐藤 太郎 を選択' })).not.toBeChecked()
    })
    // other-page の選択は残る
    expect(screen.getByText(/選択: 1 \/ /)).toBeInTheDocument()
  })

  it('disables page OK select while sender labels are unresolved', async () => {
    const user = userEvent.setup()
    let releaseSenderGate = () => {}
    const senderGate = new Promise<void>((resolve) => {
      releaseSenderGate = () => {
        resolve()
      }
    })

    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'resolve_send_year') {
        return { kind: 'test_print', year: null }
      }
      if (cmd === 'list_mochu_receipt_address_entry_ids') {
        return []
      }
      if (cmd === 'list_nenga_send_excluded_address_entry_ids') {
        return []
      }
      if (cmd === 'search_address_entries') {
        return {
          items: [addressDto('a1', '山田')],
          total: 1,
        }
      }
      if (cmd === 'get_sender_id_by_address_entry_id') {
        await senderGate
        return 'sender-a1'
      }
      if (cmd === 'get_sender_entry') {
        return { label: '自宅', archived: false }
      }
      if (cmd === 'filter_active_address_entry_ids') {
        return (args as { addressEntryIds: string[] }).addressEntryIds
      }
      throw new Error(`unexpected command ${cmd}`)
    })

    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).toBeInTheDocument()
    })

    const selectButton = screen.getByRole('button', { name: 'このページのOKを選択' })
    expect(selectButton).toBeDisabled()
    expect(screen.getByText('確認中')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).toBeDisabled()

    releaseSenderGate()
    await waitFor(() => {
      expect(selectButton).toBeEnabled()
      expect(screen.getByText('OK')).toBeInTheDocument()
    })
    expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).toBeEnabled()
    await user.click(selectButton)
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).toBeChecked()
    })
    expect(screen.queryByText(PRINT_SELECT_LABELS_PENDING_MESSAGE)).not.toBeInTheDocument()
    expect(screen.queryByText(PRINT_SELECT_NO_OK_ON_PAGE_MESSAGE)).not.toBeInTheDocument()
  })

  it('shows max selection banner when page OK select would exceed the limit', async () => {
    const user = userEvent.setup()
    const preselected = Array.from({ length: 200 }, (_, i) => `pre-${i}`)
    sessionStorage.setItem('printJobDraft', JSON.stringify({ addressEntryIds: preselected }))

    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'resolve_send_year') {
        return { kind: 'test_print', year: null }
      }
      if (cmd === 'list_mochu_receipt_address_entry_ids') {
        return []
      }
      if (cmd === 'list_nenga_send_excluded_address_entry_ids') {
        return []
      }
      if (cmd === 'search_address_entries') {
        return {
          items: [addressDto('a1', '山田')],
          total: 1,
        }
      }
      if (cmd === 'get_sender_id_by_address_entry_id') {
        return 'sender-a1'
      }
      if (cmd === 'get_sender_entry') {
        return { label: '自宅', archived: false }
      }
      if (cmd === 'filter_active_address_entry_ids') {
        return (args as { addressEntryIds: string[] }).addressEntryIds
      }
      throw new Error(`unexpected command ${cmd}`)
    })

    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'このページのOKを選択' })).toBeEnabled()
    })
    await user.click(screen.getByRole('button', { name: 'このページのOKを選択' }))
    await waitFor(() => {
      expect(screen.getByText('最大 200 件まで選択できます。')).toBeInTheDocument()
    })
    expect(screen.getByText(/選択: 200 \/ /)).toBeInTheDocument()
  })
})

describe('PrintSelectPage mourning gate', () => {
  beforeEach(() => {
    sessionStorage.clear()
    invokeMock.mockReset()
  })

  function mockNengaYear(opts: {
    mochuIds?: string[]
    mochuReject?: boolean
    items?: AddressEntryDto[]
  }) {
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'resolve_send_year') {
        return { kind: 'year', year: 2026 }
      }
      if (cmd === 'list_mochu_receipt_address_entry_ids') {
        if (opts.mochuReject) throw new Error('mochu lookup failed')
        return opts.mochuIds ?? []
      }
      if (cmd === 'list_nenga_send_excluded_address_entry_ids') {
        return []
      }
      if (cmd === 'search_address_entries') {
        return {
          items: opts.items ?? [
            addressDto('a1', '山田'),
            addressDto('a2', '佐藤'),
          ],
          total: opts.items?.length ?? 2,
        }
      }
      if (cmd === 'get_sender_id_by_address_entry_id') {
        return `sender-${(args as { addressEntryId: string }).addressEntryId}`
      }
      if (cmd === 'get_sender_entry') {
        return { label: '自宅', archived: false }
      }
      if (cmd === 'filter_active_address_entry_ids') {
        return (args as { addressEntryIds: string[] }).addressEntryIds
      }
      throw new Error(`unexpected command ${cmd}`)
    })
  }

  it('marks mochu rows disabled and excludes them from page OK select', async () => {
    const user = userEvent.setup()
    mockNengaYear({ mochuIds: ['a1'] })

    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('喪中')).toBeInTheDocument()
    })
    const yamada = screen.getByRole('checkbox', { name: '山田 太郎 を選択' })
    const sato = screen.getByRole('checkbox', { name: '佐藤 太郎 を選択' })
    expect(yamada).toBeDisabled()
    expect(sato).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'このページのOKを選択' }))
    await waitFor(() => {
      expect(yamada).not.toBeChecked()
      expect(sato).toBeChecked()
    })
    expect(screen.getByText(/選択: 1 \/ /)).toBeInTheDocument()
  })

  it('prunes mochu ids from draft after list loads', async () => {
    sessionStorage.setItem(
      'printJobDraft',
      JSON.stringify({ addressEntryIds: ['a1', 'a2'] }),
    )
    mockNengaYear({ mochuIds: ['a1'] })

    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText(/選択: 1 \/ /)).toBeInTheDocument()
    })
    expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: '佐藤 太郎 を選択' })).toBeChecked()
  })

  it('blocks proceed when mochu list fails', async () => {
    mockNengaYear({ mochuReject: true })

    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(
        screen.getByText(
          '喪中情報の取得に失敗しました。年賀状の選択を続行できません。時間をおいて再度お試しください。',
        ),
      ).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: '確認へ進む →' })).toBeDisabled()
  })
})

describe('PrintSelectPage nenga send target', () => {
  beforeEach(() => {
    sessionStorage.clear()
    invokeMock.mockReset()
  })

  function mockRows(postcardType: 'nenga' | 'mochu', excluded: string[]) {
    sessionStorage.setItem('printPostcardType', postcardType)
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'resolve_send_year') {
        return postcardType === 'nenga'
          ? { kind: 'test_print', year: null }
          : { kind: 'year', year: 2026 }
      }
      if (cmd === 'list_mochu_receipt_address_entry_ids') {
        return []
      }
      if (cmd === 'list_nenga_send_excluded_address_entry_ids') {
        if (postcardType !== 'nenga') throw new Error('mochu print must not load the flag')
        return excluded
      }
      if (cmd === 'search_address_entries') {
        return {
          items: [addressDto('a1', '山田'), addressDto('a2', '佐藤')],
          total: 2,
        }
      }
      if (cmd === 'get_sender_id_by_address_entry_id') {
        return `sender-${(args as { addressEntryId: string }).addressEntryId}`
      }
      if (cmd === 'get_sender_entry') {
        return { label: '自宅', archived: false }
      }
      if (cmd === 'filter_active_address_entry_ids') {
        return (args as { addressEntryIds: string[] }).addressEntryIds
      }
      throw new Error(`unexpected command ${cmd}`)
    })
  }

  it('disables excluded rows for nenga including test print', async () => {
    mockRows('nenga', ['a1'])
    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByText('対象外')).toBeInTheDocument()
    })
    expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: '佐藤 太郎 を選択' })).toBeEnabled()
    expect(screen.getByText('OK')).toBeInTheDocument()
  })

  it('forces print mode to normal on entrance', async () => {
    sessionStorage.setItem('printNengaSelectMode', 'unsent')
    mockRows('nenga', [])
    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(sessionStorage.getItem('printNengaSelectMode')).toBe('normal')
    })
  })

  it('does not apply the flag when printing mochu', async () => {
    mockRows('mochu', [])
    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).toBeEnabled()
    })
    expect(screen.queryByText('対象外')).not.toBeInTheDocument()
  })

  it('blocks nenga selection when the excluded list fails', async () => {
    sessionStorage.setItem('printPostcardType', 'nenga')
    sessionStorage.setItem('printJobDraft', JSON.stringify({ addressEntryIds: ['a1'] }))
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'test_print', year: null }
      if (cmd === 'list_mochu_receipt_address_entry_ids') return []
      if (cmd === 'list_nenga_send_excluded_address_entry_ids') {
        throw new Error('target lookup failed')
      }
      if (cmd === 'search_address_entries') {
        return { items: [addressDto('a1', '山田')], total: 1 }
      }
      if (cmd === 'get_sender_id_by_address_entry_id') return 'sender-a1'
      if (cmd === 'get_sender_entry') return { label: '自宅', archived: false }
      if (cmd === 'filter_active_address_entry_ids') return ['a1']
      throw new Error(`unexpected command ${cmd}`)
    })
    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(
        screen.getByText(
          '年賀状送付対象の取得に失敗しました。年賀状の選択を続行できません。時間をおいて再度お試しください。',
        ),
      ).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'このページのOKを選択' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '確認へ進む →' })).toBeDisabled()
  })

  it('keeps proceed disabled while the excluded list is pending when a draft exists', async () => {
    sessionStorage.setItem('printPostcardType', 'nenga')
    sessionStorage.setItem('printJobDraft', JSON.stringify({ addressEntryIds: ['a2'] }))
    let release: (ids: string[]) => void = () => {}
    const pending = new Promise<string[]>((resolve) => {
      release = resolve
    })
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'resolve_send_year') return { kind: 'test_print', year: null }
      if (cmd === 'list_mochu_receipt_address_entry_ids') return []
      if (cmd === 'list_nenga_send_excluded_address_entry_ids') return pending
      if (cmd === 'search_address_entries') {
        return { items: [addressDto('a2', '佐藤')], total: 1 }
      }
      if (cmd === 'get_sender_id_by_address_entry_id') {
        return `sender-${(args as { addressEntryId: string }).addressEntryId}`
      }
      if (cmd === 'get_sender_entry') return { label: '自宅', archived: false }
      if (cmd === 'filter_active_address_entry_ids') {
        return (args as { addressEntryIds: string[] }).addressEntryIds
      }
      throw new Error(`unexpected command ${cmd}`)
    })

    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )
    expect(screen.getByRole('button', { name: '確認へ進む →' })).toBeDisabled()
    release([])
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '確認へ進む →' })).toBeEnabled()
    })
  })

  it('reports how many draft rows were removed as nenga excluded', async () => {
    sessionStorage.setItem('printJobDraft', JSON.stringify({ addressEntryIds: ['a1', 'a2'] }))
    mockRows('nenga', ['a1'])
    render(
      <MemoryRouter>
        <PrintSelectPage />
      </MemoryRouter>,
    )
    expect(
      await screen.findByText('1 件は年賀状送付対象外のため選択から外しました。'),
    ).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '山田 太郎 を選択' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: '佐藤 太郎 を選択' })).toBeChecked()
  })
})
