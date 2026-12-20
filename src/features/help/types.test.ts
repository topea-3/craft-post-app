import { describe, expect, it } from 'vitest'
import { orderedLicenseDocuments } from './types'

describe('orderedLicenseDocuments', () => {
  it('returns the three known documents in display order', () => {
    const ordered = orderedLicenseDocuments([
      { id: 'notoSerifJpOfl', title: 'OFL', body: 'ofl' },
      { id: 'app', title: 'MIT', body: 'mit' },
      { id: 'thirdPartyNotices', title: '通知', body: 'notice' },
    ])
    expect(ordered?.map((document) => document.id)).toEqual([
      'app',
      'thirdPartyNotices',
      'notoSerifJpOfl',
    ])
  })

  it('returns null when a known document is missing', () => {
    expect(
      orderedLicenseDocuments([{ id: 'app', title: 'MIT', body: 'mit' }]),
    ).toBeNull()
  })
})
