import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { ConfirmDialogProvider } from '../../../components/ui/ConfirmDialogProvider'
import { PRINT_UNSAVED_LEAVE_MESSAGE } from '../messages'
import { createDefaultLayerVisibility, type PrintJobItem } from '../types'
import { PrintPreviewPage } from './PrintPreviewPage'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}))

vi.mock('../hooks/usePrintJob', () => ({
  usePrintJob: () => ({
    layoutSpec: {},
    layoutOffsets: {},
    isDirty: true,
    prefsLoading: false,
    prefsReady: true,
    prefsError: null,
    savingPrefs: false,
    selectedLayerId: null,
    setSelectedLayerId: () => {},
    setLayerVisibility: () => {},
    ensureItemVisibility: (items: PrintJobItem[]) => items,
    savePrefs: async () => true,
    resetOffsets: () => {},
  }),
}))

vi.mock('../components/PostcardPreviewCanvas', () => ({
  PostcardPreviewCanvas: () => <div>preview-canvas</div>,
}))

vi.mock('../components/PrintLayerPanel', () => ({
  PrintLayerPanel: () => <div>layer-panel</div>,
}))

const invokeMock = vi.mocked(invoke)

const sampleItem: PrintJobItem = {
  address: {
    addressEntryId: 'addr-1',
    postalCode: '1000001',
    addressLine1: '東京都千代田区',
    addressLine2: '1-1',
    addressLine3: '',
    primaryLast: '山田',
    primaryFirst: '太郎',
    coRecipients: [],
    honorificPrint: '様',
  },
  sender: {
    senderEntryId: 'sender-1',
    postalCode: '1000002',
    addressLine1: '東京都千代田区',
    addressLine2: '2-2',
    addressLine3: '',
    primaryLast: '佐藤',
    primaryFirst: '花子',
    coRecipients: [],
  },
  layerVisibility: createDefaultLayerVisibility(),
}

function renderPreview() {
  sessionStorage.setItem('printPostcardType', 'nenga')
  sessionStorage.setItem('printJobDraft', JSON.stringify({ addressEntryIds: ['addr-1'] }))

  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <div className="app-layout">
            <Link to="/addresses">住所録一覧</Link>
            <Outlet />
          </div>
        ),
        children: [
          { path: 'print/preview', element: <PrintPreviewPage /> },
          { path: 'print/confirm', element: <div>印刷確認</div> },
          { path: 'addresses', element: <div>住所録</div> },
        ],
      },
    ],
    {
      initialEntries: [
        '/print/confirm',
        { pathname: '/print/preview', state: { items: [sampleItem] } },
      ],
      initialIndex: 1,
    },
  )

  return render(
    <ConfirmDialogProvider>
      <RouterProvider router={router} />
    </ConfirmDialogProvider>,
  )
}

describe('PrintPreviewPage leave confirmation', () => {
  beforeEach(() => {
    sessionStorage.clear()
    invokeMock.mockReset()
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'resolve_send_year') return { kind: 'year', year: 2026 }
      throw new Error(`unexpected command ${cmd}`)
    })
  })

  it('asks once before leaving from the back button and stays when cancelled', async () => {
    const user = userEvent.setup()
    renderPreview()

    await screen.findByRole('heading', { name: '印刷プレビュー' })
    await user.click(screen.getByRole('button', { name: '← 戻る' }))

    const firstDialog = await screen.findByRole('dialog', { name: '確認' })
    expect(screen.getAllByRole('dialog', { name: '確認' })).toHaveLength(1)
    expect(screen.getByText(PRINT_UNSAVED_LEAVE_MESSAGE)).toBeInTheDocument()
    await user.click(within(firstDialog).getByRole('button', { name: 'キャンセル' }))

    expect(screen.getByRole('heading', { name: '印刷プレビュー' })).toBeInTheDocument()
    expect(screen.queryByText('印刷確認')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '← 戻る' }))
    const secondDialog = await screen.findByRole('dialog', { name: '確認' })
    expect(screen.getAllByRole('dialog', { name: '確認' })).toHaveLength(1)
    await user.click(within(secondDialog).getByRole('button', { name: '確認' }))
    expect(await screen.findByText('印刷確認')).toBeInTheDocument()
  })

  it('asks once before sidebar navigation and proceeds only after confirm', async () => {
    const user = userEvent.setup()
    renderPreview()

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '印刷プレビュー' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('link', { name: '住所録一覧' }))
    const firstDialog = await screen.findByRole('dialog', { name: '確認' })
    expect(screen.getAllByRole('dialog', { name: '確認' })).toHaveLength(1)
    await user.click(within(firstDialog).getByRole('button', { name: 'キャンセル' }))
    expect(screen.getByRole('heading', { name: '印刷プレビュー' })).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: '住所録一覧' }))
    const secondDialog = await screen.findByRole('dialog', { name: '確認' })
    expect(screen.getAllByRole('dialog', { name: '確認' })).toHaveLength(1)
    await user.click(within(secondDialog).getByRole('button', { name: '確認' }))
    expect(await screen.findByText('住所録')).toBeInTheDocument()
  })
})
