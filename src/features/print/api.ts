import { invoke } from '@tauri-apps/api/core'
import type {
  AddressPrintSnapshot,
  AddressPrintSnapshotDto,
  PostcardType,
  PrintJobItem,
  PrintLayoutPreference,
  PrintLayoutPreferenceDto,
  ResolvePrintJobItemsDto,
  SenderPrintSnapshot,
  SenderPrintSnapshotDto,
  UnsentNengaFromReceiptItem,
  UnsentNengaFromReceiptResultDto,
} from './types'
import {
  fromAddressPrintSnapshotDto,
  fromPrintLayoutPreferenceDto,
  fromResolvePrintJobItemsDto,
  fromSenderPrintSnapshotDto,
  fromUnsentNengaFromReceiptItemDto,
  toAddressPrintSnapshotDto,
  toSenderPrintSnapshotDto,
} from './types'
import type { LayoutOffsets } from './types'
import type { PrintLayerId } from './layout/printLayers'

/**
 * Tauri command 引数のトップレベルキーは camelCase（Rust snake_case が自動変換される）。
 * ネストした DTO フィールドは serde 既定どおり snake_case のまま。
 */
export async function filterActiveAddressEntryIds(ids: string[]): Promise<string[]> {
  const addressEntryIds = ids.slice(0, 200)
  return invoke<string[]>('filter_active_address_entry_ids', { addressEntryIds })
}

export async function resolvePrintJobItems(ids: string[]): Promise<{
  items: PrintJobItem[]
  excludedAlerts: { addressEntryId: string; reason: string }[]
}> {
  const addressEntryIds = ids.slice(0, 200)
  const dto = await invoke<ResolvePrintJobItemsDto>('resolve_print_job_items', {
    addressEntryIds,
  })
  return fromResolvePrintJobItemsDto(dto)
}

export async function buildAddressPrintSnapshot(
  addressEntryId: string,
): Promise<AddressPrintSnapshot> {
  const dto = await invoke<AddressPrintSnapshotDto>('build_address_print_snapshot', {
    addressEntryId,
  })
  return fromAddressPrintSnapshotDto(dto)
}

export async function buildSenderPrintSnapshot(
  senderEntryId: string,
): Promise<SenderPrintSnapshot> {
  const dto = await invoke<SenderPrintSnapshotDto>('build_sender_print_snapshot', {
    senderEntryId,
  })
  return fromSenderPrintSnapshotDto(dto)
}

export async function listPrintLayoutPreferences(
  postcardType: PostcardType,
): Promise<PrintLayoutPreference[]> {
  const list = await invoke<PrintLayoutPreferenceDto[]>('list_print_layout_preferences', {
    postcardType,
  })
  return (list ?? [])
    .map(fromPrintLayoutPreferenceDto)
    .filter((p): p is PrintLayoutPreference => p !== null)
}

export async function savePrintLayoutPreferences(
  postcardType: PostcardType,
  offsets: LayoutOffsets,
): Promise<void> {
  const offsetDtos = (Object.entries(offsets) as [PrintLayerId, { dx: number; dy: number }][]).map(
    ([layerId, offset]) => ({
      layer_id: layerId,
      offset_x_pt: offset.dx,
      offset_y_pt: offset.dy,
    }),
  )
  await invoke('save_print_layout_preferences', {
    postcardType,
    offsets: offsetDtos,
  })
}

export type PostcardSendBatchItemInput = {
  address: AddressPrintSnapshot
  sender: SenderPrintSnapshot
}

export type SendYearDecisionDto =
  | { kind: 'year'; year: number }
  | { kind: 'test_print' }

export async function resolveSendYear(postcardType: PostcardType): Promise<SendYearDecisionDto> {
  const raw = await invoke<{ kind: string; year?: number | null }>('resolve_send_year', {
    postcardType,
  })
  if (raw.kind === 'year' && typeof raw.year === 'number') {
    return { kind: 'year', year: raw.year }
  }
  if (raw.kind === 'test_print') {
    return { kind: 'test_print' }
  }
  throw new Error(`unexpected resolve_send_year response: kind=${raw.kind}`)
}

export async function listMochuReceiptAddressEntryIds(receiptYear: number): Promise<string[]> {
  return invoke<string[]>('list_mochu_receipt_address_entry_ids', { receiptYear })
}

export async function listNengaSendExcludedAddressEntryIds(): Promise<string[]> {
  return invoke<string[]>('list_nenga_send_excluded_address_entry_ids')
}

export async function listUnsentNengaFromReceipts(): Promise<{
  year: number
  items: UnsentNengaFromReceiptItem[]
}> {
  const dto = await invoke<UnsentNengaFromReceiptResultDto>('list_unsent_nenga_from_receipts')
  return {
    year: dto.year,
    items: (dto.items ?? []).map(fromUnsentNengaFromReceiptItemDto),
  }
}

export type NengaSendTargetUpdateResult = {
  updated_count: number
  skipped_count: number
}

export async function enableNengaSendTargets(ids: string[]): Promise<NengaSendTargetUpdateResult> {
  return invoke<NengaSendTargetUpdateResult>('enable_nenga_send_targets', { ids })
}

export async function disableNengaSendTargets(ids: string[]): Promise<NengaSendTargetUpdateResult> {
  return invoke<NengaSendTargetUpdateResult>('disable_nenga_send_targets', { ids })
}

export type CreatePostcardSendsBatchResult = {
  skipped: boolean
  reason?: string | null
}

export async function createPostcardSendsBatch(params: {
  printJobId: string
  postcardType: PostcardType
  items: PostcardSendBatchItemInput[]
}): Promise<CreatePostcardSendsBatchResult> {
  const result = await invoke<CreatePostcardSendsBatchResult | null>('create_postcard_sends_batch', {
    input: {
      print_job_id: params.printJobId,
      postcard_type: params.postcardType,
      items: params.items.map((item) => ({
        address_entry_id: item.address.addressEntryId,
        sender_entry_id: item.sender.senderEntryId,
        address_snapshot: toAddressPrintSnapshotDto(item.address),
        sender_snapshot: toSenderPrintSnapshotDto(item.sender),
      })),
    },
  })
  return result ?? { skipped: false }
}

/** Re-snapshot all items (all-or-nothing). Throws on any failure. */
export async function resnapshotPrintJobItems(
  items: PrintJobItem[],
): Promise<PrintJobItem[]> {
  const next: PrintJobItem[] = []
  for (const item of items) {
    const address = await buildAddressPrintSnapshot(item.address.addressEntryId)
    const sender = await buildSenderPrintSnapshot(item.sender.senderEntryId)
    next.push({
      address,
      sender,
      layerVisibility: item.layerVisibility,
    })
  }
  return next
}
