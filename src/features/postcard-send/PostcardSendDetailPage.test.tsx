import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { PostcardSendDetailPage } from './PostcardSendDetailPage'
import type { PostcardSendDto } from './types'
import { ConfirmDialogProvider } from '../../components/ui/ConfirmDialogProvider'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}))

const invokeMock = vi.mocked(invoke)

function sampleDto(overrides: Partial<PostcardSendDto> = {}): PostcardSendDto {
  return {
    id: 'send-1',
    print_job_id: 'job-1',
    address_entry_id: 'addr-1',
    sender_entry_id: 'sender-1',
    postcard_type: 'nenga',
    sent_on: '2026-01-01',
    source: 'manual',
    memo: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    address_entry_display_name: '山田太郎',
    address_entry_address_line: '東京都千代田区1-1',
    address_entry_archived: false,
    sender_entry_label: '自宅',
    sender_entry_display_name: '佐藤花子',
    sender_entry_archived: false,
    ...overrides,
  }
}

describe('PostcardSendDetailPage', () => {
  beforeEach(() => {
    invokeMock.mockReset()
  })

  it('does not delete when the confirmation dialog is cancelled', async () => {
    const user = userEvent.setup()
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_postcard_send') return sampleDto()
      throw new Error(`unexpected command ${cmd}`)
    })

    render(
      <ConfirmDialogProvider>
        <MemoryRouter initialEntries={['/sends/send-1']}>
          <Routes>
            <Route path="/sends/:id" element={<PostcardSendDetailPage />} />
            <Route path="/sends" element={<div>送付一覧</div>} />
          </Routes>
        </MemoryRouter>
      </ConfirmDialogProvider>,
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '送付履歴詳細' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: '削除' }))
    expect(
      await screen.findByText('この送付履歴を削除しますか？一覧からは非表示になります。'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'キャンセル' }))

    expect(invokeMock.mock.calls.filter((call) => call[0] === 'delete_postcard_send')).toHaveLength(0)
    expect(screen.getByRole('heading', { name: '送付履歴詳細' })).toBeInTheDocument()
  })
})
