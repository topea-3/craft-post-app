import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { PrintTypePage } from './PrintTypePage'
import { PRINT_UNSENT_NENGA_TEST_PRINT_MESSAGE } from '../messages'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}))

const invokeMock = vi.mocked(invoke)

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/print/type']}>
      <Routes>
        <Route path="/print/type" element={<PrintTypePage />} />
        <Route path="/print/select" element={<div>通常選択</div>} />
        <Route path="/print/unsent-nenga" element={<div>出し忘れ選択</div>} />
        <Route path="/addresses" element={<div>住所録</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('PrintTypePage unsent mode', () => {
  beforeEach(() => {
    sessionStorage.clear()
    invokeMock.mockReset()
  })

  it('shows unsent option only for nenga with a send year', async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      throw new Error(`unexpected command ${cmd}`)
    })
    renderPage()
    await waitFor(() => {
      expect(screen.getByLabelText('出し忘れ分を作成')).toBeInTheDocument()
    })
    expect(screen.getByLabelText('通常の宛名選択')).toBeChecked()
  })

  it('hides unsent option for mochu and test print', async () => {
    const user = userEvent.setup()
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'resolve_send_year') {
        const postcardType = (args as { postcardType: string }).postcardType
        if (postcardType === 'mochu') return { kind: 'year', year: 2026 }
        return { kind: 'test_print', year: null }
      }
      throw new Error(`unexpected command ${cmd}`)
    })
    renderPage()
    await waitFor(() => {
      expect(screen.getByText(PRINT_UNSENT_NENGA_TEST_PRINT_MESSAGE)).toBeInTheDocument()
    })
    expect(screen.queryByLabelText('出し忘れ分を作成')).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('種別 *'), 'mochu')
    await waitFor(() => {
      expect(screen.queryByText(PRINT_UNSENT_NENGA_TEST_PRINT_MESSAGE)).not.toBeInTheDocument()
    })
    expect(screen.queryByLabelText('出し忘れ分を作成')).not.toBeInTheDocument()
  })

  it('clears draft only when proceeding to unsent and keeps draft for normal', async () => {
    const user = userEvent.setup()
    sessionStorage.setItem('printJobDraft', JSON.stringify({ addressEntryIds: ['a1'] }))
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      throw new Error(`unexpected command ${cmd}`)
    })
    renderPage()
    await waitFor(() => {
      expect(screen.getByLabelText('通常の宛名選択')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: '宛名選択画面へ →' }))
    expect(screen.getByText('通常選択')).toBeInTheDocument()
    expect(sessionStorage.getItem('printJobDraft')).toContain('a1')
    expect(sessionStorage.getItem('printNengaSelectMode')).toBe('normal')
  })

  it('clears draft when choosing unsent and writes unsent mode', async () => {
    const user = userEvent.setup()
    sessionStorage.setItem('printJobDraft', JSON.stringify({ addressEntryIds: ['a1'] }))
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      throw new Error(`unexpected command ${cmd}`)
    })
    renderPage()
    await waitFor(() => {
      expect(screen.getByLabelText('出し忘れ分を作成')).toBeInTheDocument()
    })
    await user.click(screen.getByLabelText('出し忘れ分を作成'))
    expect(sessionStorage.getItem('printJobDraft')).toBeNull()
    sessionStorage.setItem('printJobDraft', JSON.stringify({ addressEntryIds: ['a1'] }))
    await user.click(screen.getByRole('button', { name: '宛名選択画面へ →' }))
    expect(screen.getByText('出し忘れ選択')).toBeInTheDocument()
    expect(sessionStorage.getItem('printJobDraft')).toBeNull()
    expect(sessionStorage.getItem('printNengaSelectMode')).toBe('unsent')
  })
})
