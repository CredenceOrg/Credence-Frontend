import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Modal from './Modal'

let scrollY = 0

beforeEach(() => {
  scrollY = 0
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0)
    return 0
  })
  vi.spyOn(window, 'scrollTo').mockImplementation(((options?: ScrollToOptions) => {
    if (options && typeof options === 'object' && options.top !== undefined) {
      scrollY = options.top
    }
  }) as typeof window.scrollTo)
  Object.defineProperty(window, 'scrollY', {
    get: () => scrollY,
    configurable: true,
  })
})

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
  vi.restoreAllMocks()
})

describe('Modal', () => {
  it('moves focus into the dialog and restores it when closed', () => {
    const trigger = document.createElement('button')
    trigger.type = 'button'
    trigger.textContent = 'Open modal'
    document.body.appendChild(trigger)
    trigger.focus()

    const { rerender } = render(
      <Modal open onClose={vi.fn()} labelledBy="modal-title" describedBy="modal-description">
        <h2 id="modal-title">Test modal</h2>
        <p id="modal-description">Modal description</p>
        <button type="button">First action</button>
        <button type="button">Second action</button>
      </Modal>
    )

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First action' }))

    rerender(
      <Modal
        open={false}
        onClose={vi.fn()}
        labelledBy="modal-title"
        describedBy="modal-description"
      >
        <h2 id="modal-title">Test modal</h2>
        <p id="modal-description">Modal description</p>
      </Modal>
    )

    expect(document.activeElement).toBe(trigger)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    trigger.remove()
  })

  it('only lets the topmost of two stacked modals respond to Escape', () => {
    const onCloseFirst = vi.fn()
    const onCloseSecond = vi.fn()

    render(
      <Modal open onClose={onCloseFirst} labelledBy="first-modal-title">
        <h2 id="first-modal-title">First modal</h2>
        <button type="button">First action</button>
      </Modal>
    )
    const second = render(
      <Modal open onClose={onCloseSecond} labelledBy="second-modal-title">
        <h2 id="second-modal-title">Second modal</h2>
        <button type="button">Second action</button>
      </Modal>
    )

    const [firstDialog, secondDialog] = screen.getAllByRole('dialog')
    expect(secondDialog.contains(document.activeElement)).toBe(true)

    fireEvent.keyDown(secondDialog, { key: 'Escape', bubbles: true, cancelable: true })
    expect(onCloseSecond).toHaveBeenCalledOnce()
    expect(onCloseFirst).not.toHaveBeenCalled()

    second.rerender(
      <Modal open={false} onClose={onCloseSecond} labelledBy="second-modal-title">
        <h2 id="second-modal-title">Second modal</h2>
      </Modal>
    )

    fireEvent.keyDown(firstDialog, { key: 'Escape', bubbles: true, cancelable: true })
    expect(onCloseFirst).toHaveBeenCalledOnce()
  })

  it('does not close when a drag starts inside the dialog and ends on the backdrop', () => {
    const onClose = vi.fn()
    render(
      <Modal open onClose={onClose} labelledBy="modal-title">
        <h2 id="modal-title">Test modal</h2>
        <button type="button">Action</button>
      </Modal>
    )

    const dialog = screen.getByRole('dialog')
    const backdrop = dialog.parentElement!
    fireEvent.mouseDown(dialog)
    fireEvent.mouseUp(backdrop)
    fireEvent.click(backdrop)
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.mouseDown(backdrop)
    fireEvent.mouseUp(backdrop)
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('blocks dismissal while busy', () => {
    const onClose = vi.fn()
    const { rerender } = render(
      <Modal open onClose={onClose} labelledBy="modal-title" busy>
        <h2 id="modal-title">Busy modal</h2>
        <button type="button">Action</button>
      </Modal>
    )

    const dialog = screen.getByRole('dialog')
    const backdrop = dialog.parentElement!
    fireEvent.mouseDown(backdrop)
    fireEvent.click(backdrop)
    fireEvent.keyDown(dialog, { key: 'Escape', bubbles: true, cancelable: true })
    expect(onClose).not.toHaveBeenCalled()

    rerender(
      <Modal open onClose={onClose} labelledBy="modal-title" busy={false}>
        <h2 id="modal-title">Busy modal</h2>
        <button type="button">Action</button>
      </Modal>
    )

    fireEvent.mouseDown(backdrop)
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('restores body scroll only when the stacked modals have all closed', () => {
    document.body.style.overflow = 'scroll'
    window.scrollTo({ top: 320 })

    const first = render(
      <Modal open onClose={vi.fn()} labelledBy="scroll-modal-one">
        <h2 id="scroll-modal-one">One</h2>
        <button type="button">One action</button>
      </Modal>
    )
    expect(document.body.style.overflow).toBe('hidden')

    const second = render(
      <Modal open onClose={vi.fn()} labelledBy="scroll-modal-two">
        <h2 id="scroll-modal-two">Two</h2>
        <button type="button">Two action</button>
      </Modal>
    )
    expect(document.body.style.overflow).toBe('hidden')

    first.rerender(
      <Modal open={false} onClose={vi.fn()} labelledBy="scroll-modal-one">
        <h2 id="scroll-modal-one">One</h2>
      </Modal>
    )
    expect(document.body.style.overflow).toBe('hidden')

    second.rerender(
      <Modal open={false} onClose={vi.fn()} labelledBy="scroll-modal-two">
        <h2 id="scroll-modal-two">Two</h2>
      </Modal>
    )
    expect(document.body.style.overflow).toBe('scroll')
    expect(window.scrollY).toBe(320)
  })

  it('does not render the dialog inside an aria-hidden ancestor', () => {
    render(
      <Modal open onClose={vi.fn()} labelledBy="modal-title">
        <h2 id="modal-title">Test modal</h2>
        <button type="button">Action</button>
      </Modal>
    )

    expect(screen.getByRole('dialog').closest('[aria-hidden="true"]')).toBeNull()
  })
})
