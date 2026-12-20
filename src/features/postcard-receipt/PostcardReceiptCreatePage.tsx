import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { PostcardReceiptForm } from './PostcardReceiptForm'
import { usePostcardReceiptForm } from './usePostcardReceiptForm'
import { useConfirm } from '../../components/ui/confirmDialogContext'

export function PostcardReceiptCreatePage() {
  const navigate = useNavigate()
  const confirm = useConfirm()

  const handleSuccess = useCallback(
    (id: string, createdCount: number) => {
      if (createdCount > 1) {
        navigate('/receipts')
        return
      }
      navigate(`/receipts/${id}`)
    },
    [navigate],
  )

  const form = usePostcardReceiptForm(handleSuccess)

  const handleCancel = async () => {
    if (form.isDirty) {
      const confirmed = await confirm('入力内容を破棄して一覧に戻りますか？')
      if (!confirmed) return
    }
    navigate('/receipts')
  }

  return (
    <div className="address-form-container">
      <header className="address-form-header">
        <h1>受取履歴新規作成</h1>
        <button
          type="button"
          className="link-button"
          onClick={handleCancel}
          disabled={form.isSubmitting}
        >
          キャンセル
        </button>
      </header>
      <PostcardReceiptForm form={form} onCancel={handleCancel} allowMultiAddress />
    </div>
  )
}
