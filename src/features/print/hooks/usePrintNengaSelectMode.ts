export type PrintNengaSelectMode = 'normal' | 'unsent'

const STORAGE_KEY = 'printNengaSelectMode'

export function readPrintNengaSelectMode(): PrintNengaSelectMode {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (raw === 'unsent') return 'unsent'
  } catch {
    /* ignore */
  }
  return 'normal'
}

export function writePrintNengaSelectMode(mode: PrintNengaSelectMode): void {
  sessionStorage.setItem(STORAGE_KEY, mode)
}

export function clearPrintNengaSelectMode(): void {
  sessionStorage.removeItem(STORAGE_KEY)
}

export function printSelectPathForMode(
  mode: PrintNengaSelectMode = readPrintNengaSelectMode(),
): '/print/unsent-nenga' | '/print/select' {
  return mode === 'unsent' ? '/print/unsent-nenga' : '/print/select'
}

export function readPrintJobDraftIdsUntruncated(): string[] {
  try {
    const raw = sessionStorage.getItem('printJobDraft')
    if (!raw) return []
    const parsed = JSON.parse(raw) as { addressEntryIds?: unknown }
    if (!parsed || !Array.isArray(parsed.addressEntryIds)) return []
    const seen = new Set<string>()
    const ids: string[] = []
    for (const id of parsed.addressEntryIds) {
      if (typeof id !== 'string' || seen.has(id)) continue
      seen.add(id)
      ids.push(id)
    }
    return ids
  } catch {
    return []
  }
}

export function writePrintJobDraftIds(addressEntryIds: string[]): void {
  sessionStorage.setItem(
    'printJobDraft',
    JSON.stringify({ addressEntryIds, excludedAlerts: [] }),
  )
}
