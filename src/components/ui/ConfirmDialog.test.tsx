import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'
import { ConfirmDialogProvider } from './ConfirmDialogProvider'
import { ConfirmRouteCancel } from './ConfirmRouteCancel'
import { useConfirm } from './confirmDialogContext'

describe('ConfirmDialog', () => {
  it('calls onConfirm when 確認 is clicked', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(<ConfirmDialog message="削除しますか？" onConfirm={onConfirm} onCancel={onCancel} />)

    expect(screen.getByRole('dialog', { name: '確認' })).toBeInTheDocument()
    expect(screen.getByText('削除しますか？')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '確認' }))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('calls onCancel when キャンセル is clicked or Escape is pressed', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(<ConfirmDialog message="削除しますか？" onConfirm={onConfirm} onCancel={onCancel} />)

    await user.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(onCancel).toHaveBeenCalledOnce()

    await user.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledTimes(2)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('traps Tab inside the dialog and restores focus after close', async () => {
    const user = userEvent.setup()
    const layout = document.createElement('div')
    layout.className = 'app-layout'
    document.body.appendChild(layout)

    const onCancel = vi.fn()
    const { rerender } = render(<button type="button">削除</button>)
    const trigger = screen.getByRole('button', { name: '削除' })
    trigger.focus()

    rerender(
      <>
        <button type="button">削除</button>
        <ConfirmDialog message="削除しますか？" onConfirm={() => {}} onCancel={onCancel} />
      </>,
    )

    expect(layout).toHaveAttribute('inert')
    expect(screen.getByRole('button', { name: 'キャンセル' })).toHaveFocus()

    await user.tab()
    expect(screen.getByRole('button', { name: '確認' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'キャンセル' })).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: '確認' })).toHaveFocus()

    rerender(<button type="button">削除</button>)
    expect(layout).not.toHaveAttribute('inert')
    expect(screen.getByRole('button', { name: '削除' })).toHaveFocus()
    layout.remove()
  })
})

function ConfirmProbe() {
  const confirm = useConfirm()
  return (
    <button
      type="button"
      onClick={() => {
        void confirm('この項目を削除しますか？').then((ok) => {
          document.body.dataset.confirmed = ok ? 'yes' : 'no'
        })
      }}
    >
      開く
    </button>
  )
}

function ParallelConfirmProbe() {
  const confirm = useConfirm()
  return (
    <>
      <button
        type="button"
        onClick={() => {
          void confirm('一つ目').then((ok) => {
            document.body.dataset.first = ok ? 'yes' : 'no'
          })
        }}
      >
        一つ目を開く
      </button>
      <button
        type="button"
        onClick={() => {
          void confirm('二つ目').then((ok) => {
            document.body.dataset.second = ok ? 'yes' : 'no'
          })
        }}
      >
        二つ目を開く
      </button>
    </>
  )
}

describe('ConfirmDialogProvider', () => {
  it('resolves true after 確認 and false after キャンセル', async () => {
    const user = userEvent.setup()
    render(
      <ConfirmDialogProvider>
        <ConfirmProbe />
      </ConfirmDialogProvider>,
    )

    await user.click(screen.getByRole('button', { name: '開く' }))
    expect(await screen.findByRole('dialog', { name: '確認' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '確認' }))
    expect(document.body.dataset.confirmed).toBe('yes')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '開く' }))
    await user.click(await screen.findByRole('button', { name: 'キャンセル' }))
    expect(document.body.dataset.confirmed).toBe('no')
  })

  it('closes through the provider when Escape is pressed', async () => {
    const user = userEvent.setup()
    render(
      <ConfirmDialogProvider>
        <ConfirmProbe />
      </ConfirmDialogProvider>,
    )

    await user.click(screen.getByRole('button', { name: '開く' }))
    expect(await screen.findByRole('dialog', { name: '確認' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(document.body.dataset.confirmed).toBe('no')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('replaces an open confirm and resolves the previous call as false', async () => {
    const user = userEvent.setup()
    render(
      <ConfirmDialogProvider>
        <ParallelConfirmProbe />
      </ConfirmDialogProvider>,
    )

    await user.click(screen.getByRole('button', { name: '一つ目を開く' }))
    expect(await screen.findByText('一つ目')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '二つ目を開く' }))
    expect(document.body.dataset.first).toBe('no')
    expect(await screen.findByText('二つ目')).toBeInTheDocument()
    expect(screen.queryByText('一つ目')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '確認' }))
    expect(document.body.dataset.second).toBe('yes')
  })

  it('settles a pending confirm as false when the route changes', async () => {
    const user = userEvent.setup()
    render(
      <ConfirmDialogProvider>
        <MemoryRouter initialEntries={['/']}>
          <ConfirmRouteCancel />
          <Routes>
            <Route
              path="/"
              element={
                <>
                  <ConfirmProbe />
                  <Link to="/next">次へ</Link>
                </>
              }
            />
            <Route path="/next" element={<div>次の画面</div>} />
          </Routes>
        </MemoryRouter>
      </ConfirmDialogProvider>,
    )

    await user.click(screen.getByRole('button', { name: '開く' }))
    expect(await screen.findByRole('dialog', { name: '確認' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: '次へ' }))
    expect(await screen.findByText('次の画面')).toBeInTheDocument()
    expect(document.body.dataset.confirmed).toBe('no')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
