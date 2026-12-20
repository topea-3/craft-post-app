export const LICENSE_DOCUMENT_IDS = ['app', 'thirdPartyNotices', 'notoSerifJpOfl'] as const

export type LicenseDocumentId = (typeof LICENSE_DOCUMENT_IDS)[number]

export type BundledLicenseDocument = {
  id: LicenseDocumentId
  title: string
  body: string
}

export type BundledLicensesDto = {
  documents: BundledLicenseDocument[]
}

export const LICENSE_LOADING_MESSAGE = 'ライセンスを読み込んでいます。'
export const LICENSE_LOAD_FAILED_MESSAGE = 'ライセンス情報を読み込めませんでした。'

export function isLicenseDocumentId(value: string): value is LicenseDocumentId {
  return (LICENSE_DOCUMENT_IDS as readonly string[]).includes(value)
}

export function orderedLicenseDocuments(
  documents: BundledLicenseDocument[] | undefined,
): BundledLicenseDocument[] | null {
  if (!documents) return null
  const byId = new Map<LicenseDocumentId, BundledLicenseDocument>()
  for (const document of documents) {
    if (!isLicenseDocumentId(document.id)) continue
    byId.set(document.id, document)
  }
  const ordered = LICENSE_DOCUMENT_IDS.map((id) => byId.get(id)).filter(
    (document): document is BundledLicenseDocument => document != null,
  )
  return ordered.length === LICENSE_DOCUMENT_IDS.length ? ordered : null
}
