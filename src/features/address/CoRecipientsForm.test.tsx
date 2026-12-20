import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDialogProvider } from '../../components/ui/ConfirmDialogProvider'
import { CoRecipientsForm } from './CoRecipientsForm'

const coRecipient = {
  last: '山田',
  first: '花子',
  kanaLast: '',
  kanaFirst: '',
}

describe('CoRecipientsForm', () => {
  it('does not remove a row when delete is cancelled', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    render(
      <ConfirmDialogProvider>
        <CoRecipientsForm
          values={[coRecipient]}
          onChangeRow={() => {}}
          onAdd={() => {}}
          onRemove={onRemove}
        />
      </ConfirmDialogProvider>,
    )

    await user.click(screen.getByRole('button', { name: '削除' }))
    expect(await screen.findByText('この連名を削除しますか？入力内容は破棄されます。')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(onRemove).not.toHaveBeenCalled()
  })

  it('removes an empty row without asking for confirmation', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    render(
      <ConfirmDialogProvider>
        <CoRecipientsForm
          values={[{ last: '', first: '', kanaLast: '', kanaFirst: '' }]}
          onChangeRow={() => {}}
          onAdd={() => {}}
          onRemove={onRemove}
        />
      </ConfirmDialogProvider>,
    )

    await user.click(screen.getByRole('button', { name: '削除' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(onRemove).toHaveBeenCalledWith(0)
  })

  it('removes a row after delete is confirmed', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    render(
      <ConfirmDialogProvider>
        <CoRecipientsForm
          values={[coRecipient]}
          onChangeRow={() => {}}
          onAdd={() => {}}
          onRemove={onRemove}
        />
      </ConfirmDialogProvider>,
    )

    await user.click(screen.getByRole('button', { name: '削除' }))
    await user.click(await screen.findByRole('button', { name: '確認' }))
    expect(onRemove).toHaveBeenCalledWith(0)
  })
})
