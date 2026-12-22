import { describe, expect, it, vi } from 'vitest'
import { downloadCsv } from './transactionsExport'

interface AnchorStub {
  href: string
  download: string
  style: { display: string }
  click: ReturnType<typeof vi.fn>
}

function createDocumentStub() {
  const anchor: AnchorStub = {
    href: '',
    download: '',
    style: { display: '' },
    click: vi.fn(),
  }
  const body = {
    appendChild: vi.fn(),
    removeChild: vi.fn(),
  }
  const doc = {
    createElement: vi.fn(() => anchor),
    body,
  } as unknown as Document
  return { doc, anchor, body }
}

describe('downloadCsv deferred object-URL revocation', () => {
  it('does not revoke the object URL synchronously', () => {
    const { doc } = createDocumentStub()
    const createObjectURL = vi.fn(() => 'blob:deferred')
    const revokeObjectURL = vi.fn()
    let runScheduled: (() => void) | undefined

    downloadCsv('id,type\r\n1,test\r\n', 'transactions.csv', {
      document: doc,
      createObjectURL,
      revokeObjectURL,
      schedule: (fn) => {
        runScheduled = fn
      },
    })

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    expect(runScheduled).toBeTypeOf('function')
  })

  it('revokes the object URL once after the scheduled callback runs', () => {
    const { doc } = createDocumentStub()
    const createObjectURL = vi.fn(() => 'blob:deferred')
    const revokeObjectURL = vi.fn()
    const scheduled: Array<() => void> = []

    downloadCsv('id,type\r\n1,test\r\n', 'transactions.csv', {
      document: doc,
      createObjectURL,
      revokeObjectURL,
      schedule: (fn) => {
        scheduled.push(fn)
      },
    })

    expect(scheduled).toHaveLength(1)
    expect(revokeObjectURL).not.toHaveBeenCalled()

    scheduled[0]()

    expect(revokeObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:deferred')
  })

  it('clicks the anchor and removes it from document.body straight away', () => {
    const { doc, anchor, body } = createDocumentStub()
    const events: string[] = []
    body.appendChild.mockImplementation(() => events.push('append'))
    anchor.click.mockImplementation(() => events.push('click'))
    body.removeChild.mockImplementation(() => events.push('remove'))

    downloadCsv('id,type\r\n1,test\r\n', 'transactions.csv', {
      document: doc,
      createObjectURL: vi.fn(() => 'blob:immediate'),
      revokeObjectURL: vi.fn(),
      schedule: () => events.push('schedule'),
    })

    expect(events).toEqual(['append', 'click', 'remove', 'schedule'])
    expect(body.removeChild).toHaveBeenCalledWith(anchor)
    expect(anchor.download).toBe('transactions.csv')
    expect(anchor.href).toBe('blob:immediate')
  })

  it('uses setTimeout with a short delay as the default scheduler', () => {
    vi.useFakeTimers()
    try {
      const { doc } = createDocumentStub()
      const revokeObjectURL = vi.fn()

      downloadCsv('id,type\r\n1,test\r\n', 'transactions.csv', {
        document: doc,
        createObjectURL: vi.fn(() => 'blob:default-schedule'),
        revokeObjectURL,
      })

      expect(revokeObjectURL).not.toHaveBeenCalled()
      vi.advanceTimersByTime(999)
      expect(revokeObjectURL).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(revokeObjectURL).toHaveBeenCalledTimes(1)
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:default-schedule')
    } finally {
      vi.useRealTimers()
    }
  })
})
