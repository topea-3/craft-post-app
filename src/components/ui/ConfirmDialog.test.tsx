import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'
import { ConfirmDialogProvider } from './ConfirmDialogProvider'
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
})
