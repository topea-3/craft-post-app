import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { clearPrintJobDraft } from '../hooks/usePrintJobDraft'
import {
  clearPrintNengaSelectMode,
  readPrintNengaSelectMode,
  writePrintNengaSelectMode,
  type PrintNengaSelectMode,
} from '../hooks/usePrintNengaSelectMode'
import { usePrintPostcardType } from '../hooks/usePrintPostcardType'
import { useSendYearDecision } from '../hooks/useSendYearDecision'
import { PrintTestPrintBanner } from '../components/PrintTestPrintBanner'
import { PRINT_OPERATION_ERROR_MESSAGE, PRINT_UNSENT_NENGA_TEST_PRINT_MESSAGE } from '../messages'
import { POSTCARD_TYPE_OPTIONS, type PostcardType } from '../types'

export function PrintTypePage() {
  const navigate = useNavigate()
  const { postcardType, setPostcardType } = usePrintPostcardType()
  const { decision, isTestPrint, error: sendYearError } = useSendYearDecision(postcardType)
  const canProceed = decision != null && !sendYearError
  const showCreateMethod = postcardType === 'nenga' && decision?.kind === 'year'
  const [createMode, setCreateMode] = useState<PrintNengaSelectMode>(() => readPrintNengaSelectMode())

  useEffect(() => {
    if (decision == null) return
    if (postcardType !== 'nenga' || decision.kind !== 'year') {
      writePrintNengaSelectMode('normal')
    }
  }, [decision, postcardType])

  const handleCancel = () => {
    clearPrintJobDraft()
    clearPrintNengaSelectMode()
    navigate('/addresses')
  }

  const handleTypeChange = (next: PostcardType) => {
    setPostcardType(next)
    if (next !== 'nenga') {
      setCreateMode('normal')
      writePrintNengaSelectMode('normal')
    }
  }

  const handleModeChange = (next: PrintNengaSelectMode) => {
    setCreateMode(next)
    clearPrintJobDraft()
  }

  const handleProceed = () => {
    if (!canProceed) return
    const unsent = showCreateMethod && createMode === 'unsent'
    if (unsent) {
      writePrintNengaSelectMode('unsent')
      clearPrintJobDraft()
      navigate('/print/unsent-nenga')
      return
    }
    writePrintNengaSelectMode('normal')
    navigate('/print/select')
  }

  const radioMode: PrintNengaSelectMode = showCreateMethod ? createMode : 'normal'

  return (
    <div className="print-page">
      <div className="print-page-header">
        <h1 className="print-page-title">印刷するはがきの種類</h1>
      </div>

      {sendYearError ? (
        <p className="print-error" role="alert">
          {PRINT_OPERATION_ERROR_MESSAGE}
        </p>
      ) : null}
      <PrintTestPrintBanner visible={isTestPrint} />

      <section className="print-type-panel" aria-labelledby="print-type-panel-title">
        <h2 id="print-type-panel-title" className="print-type-panel-title">
          はがき種別
        </h2>
        <label className="print-type-field" htmlFor="print-postcard-type">
          <span>
            種別 <span aria-hidden="true">*</span>
          </span>
          <select
            id="print-postcard-type"
            value={postcardType}
            onChange={(e) => handleTypeChange(e.target.value as PostcardType)}
          >
            {POSTCARD_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        {showCreateMethod ? (
          <fieldset className="print-type-mode">
            <legend>作成方法</legend>
            <label>
              <input
                type="radio"
                name="print-nenga-select-mode"
                checked={radioMode === 'normal'}
                onChange={() => handleModeChange('normal')}
              />
              通常の宛名選択
            </label>
            <label>
              <input
                type="radio"
                name="print-nenga-select-mode"
                checked={radioMode === 'unsent'}
                onChange={() => handleModeChange('unsent')}
              />
              出し忘れ分を作成
            </label>
          </fieldset>
        ) : null}

        {postcardType === 'nenga' && isTestPrint ? (
          <p className="print-muted">{PRINT_UNSENT_NENGA_TEST_PRINT_MESSAGE}</p>
        ) : null}
      </section>

      <div className="print-page-footer print-type-footer">
        <div className="print-page-actions">
          <button type="button" className="btn btn-label btn-normal" onClick={handleCancel}>
            キャンセル
          </button>
          <button
            type="button"
            className="btn btn-label btn-primary print-primary-button"
            onClick={handleProceed}
            disabled={!canProceed}
          >
            宛名選択画面へ →
          </button>
        </div>
      </div>
    </div>
  )
}
