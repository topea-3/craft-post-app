import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  LICENSE_LOAD_FAILED_MESSAGE,
  LICENSE_LOADING_MESSAGE,
  orderedLicenseDocuments,
  type BundledLicenseDocument,
  type BundledLicensesDto,
  type LicenseDocumentId,
} from './types'

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; documents: BundledLicenseDocument[] }
  | { status: 'error' }

export function HelpPage() {
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' })
  const [selectedId, setSelectedId] = useState<LicenseDocumentId>('app')

  useEffect(() => {
    let cancelled = false
    void invoke<BundledLicensesDto>('get_bundled_licenses')
      .then((result) => {
        if (cancelled) return
        const documents = orderedLicenseDocuments(result.documents)
        if (!documents) {
          setLoadState({ status: 'error' })
          return
        }
        setLoadState({ status: 'ready', documents })
        setSelectedId('app')
      })
      .catch((error: unknown) => {
        console.error('get_bundled_licenses failed:', error)
        if (!cancelled) setLoadState({ status: 'error' })
      })
    return () => {
      cancelled = true
    }
  }, [])

  const selected =
    loadState.status === 'ready'
      ? (loadState.documents.find((document) => document.id === selectedId) ??
        loadState.documents[0])
      : null

  return (
    <section className="help-page">
      <h2 className="form-section-title">ヘルプ</h2>
      <h3 className="help-license-heading">ライセンス</h3>
      {loadState.status === 'loading' ? <p>{LICENSE_LOADING_MESSAGE}</p> : null}
      {loadState.status === 'error' ? <p>{LICENSE_LOAD_FAILED_MESSAGE}</p> : null}
      {loadState.status === 'ready' && selected ? (
        <>
          <div className="help-license-tabs" role="tablist" aria-label="ライセンス文書">
            {loadState.documents.map((document) => {
              const selectedTab = document.id === selected.id
              return (
                <button
                  key={document.id}
                  type="button"
                  role="tab"
                  id={`help-license-tab-${document.id}`}
                  aria-selected={selectedTab}
                  aria-controls="help-license-panel"
                  className={`help-license-tab${selectedTab ? ' help-license-tab-active' : ''}`}
                  onClick={() => setSelectedId(document.id)}
                >
                  {document.title}
                </button>
              )
            })}
          </div>
          <pre
            id="help-license-panel"
            className="help-license-body"
            role="tabpanel"
            aria-labelledby={`help-license-tab-${selected.id}`}
          >
            {selected.body}
          </pre>
        </>
      ) : null}
    </section>
  )
}
