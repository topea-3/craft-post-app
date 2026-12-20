import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAddressEntryForm } from './useAddressEntryForm'
import { AddressEntryForm } from './AddressEntryForm'
import { useConfirm } from '../../components/ui/confirmDialogContext'

export type AddressEntryCreatePageProps = {
  onCreated?: () => void
  onCancel?: () => void
}

export function AddressEntryCreatePage({ onCreated, onCancel }: AddressEntryCreatePageProps) {
  const navigate = useNavigate()
  const confirm = useConfirm()

  const handleSuccess = useCallback(() => {
    if (onCreated) {
      onCreated()
      return
    }
    alert('住所録を登録しました。')
    navigate('/addresses')
  }, [navigate, onCreated])

  const {
    values,
    errors,
    isSubmitting,
    isDirty,
    updatePrimaryName,
    updateAddress,
    addCoRecipient,
    updateCoRecipient,
    removeCoRecipient,
    updateHonorific,
    updateMemo,
    updateNengaSendTarget,
    submit,
  } = useAddressEntryForm(handleSuccess)

  const handleCancel = async () => {
    if (isDirty) {
      const confirmed = await confirm(
        '編集中の内容を破棄して一覧に戻ります。よろしいですか？',
      )
      if (!confirmed) return
    }
    if (onCancel) {
      onCancel()
      return
    }
    navigate('/addresses')
  }

  return (
    <AddressEntryForm
      mode="create"
      values={values}
      errors={errors}
      isSubmitting={isSubmitting}
      onSubmit={submit}
      onCancel={handleCancel}
      onChangePrimaryName={updatePrimaryName}
      onChangeAddress={updateAddress}
      onAddCoRecipient={addCoRecipient}
      onChangeCoRecipient={updateCoRecipient}
      onRemoveCoRecipient={removeCoRecipient}
      onChangeHonorific={updateHonorific}
      onChangeMemo={updateMemo}
      onChangeNengaSendTarget={updateNengaSendTarget}
    />
  )
}

