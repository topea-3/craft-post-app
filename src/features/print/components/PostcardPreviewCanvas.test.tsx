import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { mochuLayoutSpec } from '../layout/mochuLayoutSpec'
import { nengaLayoutSpec } from '../layout/nengaLayoutSpec'
import {
  createDefaultLayerVisibility,
  createDefaultLayoutOffsets,
  type PrintJobItem,
} from '../types'
import { PostcardPreviewCanvas } from './PostcardPreviewCanvas'

function item(
  addressLine1: string,
  senderLine1 = '差出人住所',
  sender: Partial<PrintJobItem['sender']> = {},
  address: Partial<PrintJobItem['address']> = {},
): PrintJobItem {
  return {
    address: {
      addressEntryId: 'addr-1',
      postalCode: '1000001',
      addressLine1,
      addressLine2: '神南1-1-1',
      addressLine3: '',
      primaryLast: '山田',
      primaryFirst: '太郎',
      coRecipients: [],
      honorificPrint: '様',
      ...address,
    },
    sender: {
      senderEntryId: 'sender-1',
      postalCode: '1000002',
      addressLine1: senderLine1,
      addressLine2: '1-1',
      addressLine3: '',
      primaryLast: '佐藤',
      primaryFirst: '花子',
      coRecipients: [],
      ...sender,
    },
    layerVisibility: createDefaultLayerVisibility(),
  }
}

function renderCanvas(
  addressLine1: string,
  senderLine1?: string,
  options?: {
    layoutSpec?: typeof nengaLayoutSpec
    sender?: Partial<PrintJobItem['sender']>
  },
) {
  return render(
    <PostcardPreviewCanvas
      item={item(addressLine1, senderLine1, options?.sender)}
      layoutSpec={options?.layoutSpec ?? nengaLayoutSpec}
      layoutOffsets={createDefaultLayoutOffsets()}
      selectedLayerId={null}
      onSelectLayer={() => {}}
      onOffsetChange={() => {}}
      captureMode
    />,
  )
}

describe('PostcardPreviewCanvas recipient address wrap', () => {
  it('keeps a short address on one column and leaves the name at the spec origin', () => {
    const { container } = renderCanvas('東京都千代田区')
    const address = container.querySelector('[data-print-layer="recipient.address1"]')
    const name = container.querySelector('[data-print-layer="recipient.primaryLast"]')

    const given = container.querySelector('[data-print-layer="recipient.primaryFirst"]')
    expect(address?.querySelectorAll('[data-address-column]')).toHaveLength(1)
    expect(address).toHaveStyle({ left: '87.5mm' })
    expect(name).toHaveStyle({ left: '60.5mm' })
    expect(parseFloat((name as HTMLElement).style.top)).toBeLessThan(
      parseFloat((given as HTMLElement).style.top),
    )
  })

  it('wraps a long address line and shifts the next line and the name left', () => {
    const text = 'あ'.repeat(21)
    const { container } = renderCanvas(text, text)
    const address1 = container.querySelector('[data-print-layer="recipient.address1"]')
    const address2 = container.querySelector('[data-print-layer="recipient.address2"]')
    const name = container.querySelector('[data-print-layer="recipient.primaryLast"]')
    const columns = address1?.querySelectorAll('[data-address-column]')

    expect(columns).toHaveLength(2)
    expect(address1?.textContent).toBe(text)
    expect(address1).toHaveStyle({ left: '79.5mm' })
    expect(columns?.[0]).toHaveStyle({ left: '8mm' })
    expect(columns?.[1]).toHaveStyle({ left: '0mm' })
    expect(address2).toHaveStyle({ left: '71.5mm' })
    expect(name).toHaveStyle({ left: '52.5mm' })
  })

  it('wraps a long sender address above the postal boxes and shifts the sender name left', () => {
    const text = 'あ'.repeat(21)
    const { container } = renderCanvas('東京都千代田区', text)
    const sender1 = container.querySelector('[data-print-layer="sender.address1"]')
    const sender2 = container.querySelector('[data-print-layer="sender.address2"]')
    const senderName = container.querySelector('[data-print-layer="sender.primaryLast"]')
    const columns = sender1?.querySelectorAll('[data-address-column]')

    expect(columns).toHaveLength(2)
    expect(sender1?.textContent).toBe(text)
    expect(sender1).toHaveStyle({ left: '28mm' })
    expect(columns?.[0]).toHaveStyle({ left: '4mm' })
    expect(columns?.[1]).toHaveStyle({ left: '0mm' })
    expect(sender2).toHaveStyle({ left: '24mm' })
    expect(senderName).toHaveStyle({ left: '10mm' })
  })

  it('keeps a full-size wrap for a long sender building when a co-recipient is present', () => {
    const building = 'パークシティ渋谷ザタワー301'
    const { container } = renderCanvas('東京都千代田区', '茨城県水戸市', {
      sender: {
        addressLine2: '差出2-1-1',
        addressLine3: building,
        coRecipients: [{ last: '太郎', first: '花子', omitLast: false }],
      },
    })
    const line3 = container.querySelector('[data-print-layer="sender.address3"]')
    const coName = container.querySelector('[data-print-layer="sender.coLast.1"]')

    expect(line3?.querySelectorAll('[data-address-column]')).toHaveLength(2)
    expect(line3?.textContent).toBe(building)
    expect(parseFloat((line3 as HTMLElement).style.fontSize)).toBeCloseTo(9.6)
    expect(coName).toHaveStyle({ left: '4mm' })
  })

  it('converts halfwidth hyphens in recipient and sender addresses on the canvas', () => {
    const { container } = render(
      <PostcardPreviewCanvas
        item={item(
          '区1-2',
          '市3-4',
          { addressLine2: '1-2-3', addressLine3: 'ビルA-301' },
          { addressLine2: '神南5-6', addressLine3: '館B-101', primaryLast: '山-田' },
        )}
        layoutSpec={nengaLayoutSpec}
        layoutOffsets={createDefaultLayoutOffsets()}
        selectedLayerId={null}
        onSelectLayer={() => {}}
        onOffsetChange={() => {}}
        captureMode
      />,
    )
    const recipient1 = container.querySelector('[data-print-layer="recipient.address1"]')
    const recipient2 = container.querySelector('[data-print-layer="recipient.address2"]')
    const recipient3 = container.querySelector('[data-print-layer="recipient.address3"]')
    const sender1 = container.querySelector('[data-print-layer="sender.address1"]')
    const sender2 = container.querySelector('[data-print-layer="sender.address2"]')
    const sender3 = container.querySelector('[data-print-layer="sender.address3"]')
    const recipientName = container.querySelector('[data-print-layer="recipient.primaryLast"]')

    expect(recipient1?.textContent).toBe('区1－2')
    expect(recipient2?.textContent).toBe('神南5－6')
    expect(recipient3?.textContent).toBe('館B－101')
    expect(sender1?.textContent).toBe('市3－4')
    expect(sender2?.textContent).toBe('1－2－3')
    expect(sender3?.textContent).toBe('ビルA－301')
    expect(recipientName?.textContent).toBe('山-田')
  })

  it('keeps an 18 character recipient address on one column for mochu', () => {
    const { container } = renderCanvas('あ'.repeat(18), '差出人住所', {
      layoutSpec: mochuLayoutSpec,
    })
    const address = container.querySelector('[data-print-layer="recipient.address1"]')
    expect(address?.querySelectorAll('[data-address-column]')).toHaveLength(1)
    expect(address).toHaveStyle({ left: '87.5mm' })
  })
})
