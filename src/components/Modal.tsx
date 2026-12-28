import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { useScrollPreserver } from '../hooks/useScrollPreserver'
import './Modal.css'

let modalStack: string[] = []
const EMPTY_STACK: string[] = []
const stackListeners = new Set<() => void>()

function notifyStackListeners(): void {
  stackListeners.forEach((listener) => listener())
}

function subscribeToStack(listener: () => void): () => void {
  stackListeners.add(listener)
  return () => {
    stackListeners.delete(listener)
  }
}

function getStackSnapshot(): string[] {
  return modalStack
}

function getServerStackSnapshot(): string[] {
  return EMPTY_STACK
}

function pushModal(id: string): void {
  if (modalStack.includes(id)) return
  modalStack = [...modalStack, id]
  notifyStackListeners()
}

function removeModal(id: string): void {
  if (!modalStack.includes(id)) return
  modalStack = modalStack.filter((entry) => entry !== id)
  notifyStackListeners()
}

function getTopModalId(): string | undefined {
  return modalStack[modalStack.length - 1]
}

export interface ModalProps {
  /** Whether the modal is mounted and visible. */
  open: boolean
  /** Called when the user dismisses the modal (Escape, backdrop click). */
  onClose?: () => void
  /** Alias for `onClose`. */
  onDismiss?: () => void
  /** ID of the element that labels the dialog. */
  labelledBy?: string
  /** ID of the element that describes the dialog. */
  describedBy?: string
  /** Alias for `labelledBy`. */
  ariaLabelledBy?: string
  /** Alias for `describedBy`. */
  ariaDescribedBy?: string
  /** Element focused when the modal opens. Defaults to the first focusable element. */
  initialFocusRef?: RefObject<HTMLElement | null>
  /** Element that receives focus when the modal closes. */
  returnFocusRef?: RefObject<HTMLElement | null>
  /** Whether Escape and backdrop clicks may dismiss the modal. Defaults to `true`. */
  dismissible?: boolean
  /** Blocks dismissal while an async action is in flight. Defaults to `false`. */
  busy?: boolean
  /** Class name applied to the dialog panel. */
  className?: string
  /** Class name applied to the backdrop wrapper. */
  backdropClassName?: string
  /** Backdrop alignment. `end` pins the dialog to the right edge. */
  placement?: 'center' | 'end'
  /** Optional explicit backdrop z-index. */
  zIndex?: number
  children: ReactNode
}

/**
 * Shared modal primitive: renders through a portal, manages a stacking counter,
 * traps focus, locks body scroll, wires labelled-by/described-by, and funnels
 * Escape/backdrop dismissal through the topmost modal.
 */
export default function Modal({
  open,
  onClose,
  onDismiss,
  labelledBy,
  describedBy,
  ariaLabelledBy,
  ariaDescribedBy,
  initialFocusRef,
  returnFocusRef,
  dismissible = true,
  busy = false,
  className,
  backdropClassName,
  placement = 'center',
  zIndex,
  children,
}: ModalProps) {
  const id = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const scrimRef = useRef<HTMLDivElement>(null)
  const pointerDownInsideRef = useRef(false)

  const stack = useSyncExternalStore(subscribeToStack, getStackSnapshot, getServerStackSnapshot)
  const isBottom = stack[0] === id

  const onCloseRef = useRef(onClose ?? onDismiss)
  onCloseRef.current = onClose ?? onDismiss
  const busyRef = useRef(busy)
  busyRef.current = busy
  const dismissibleRef = useRef(dismissible)
  dismissibleRef.current = dismissible

  const handleEscape = useCallback(() => {
    if (getTopModalId() !== id) return
    if (!dismissibleRef.current || busyRef.current) return
    onCloseRef.current?.()
  }, [id])

  useFocusTrap({
    containerRef: dialogRef,
    isActive: open,
    initialFocusRef,
    returnFocusRef,
    onEscape: handleEscape,
  })

  // Scroll is owned by the bottom-most open modal so the body stays locked for
  // as long as any modal remains in the stack.
  useScrollPreserver({ isActive: open && isBottom })

  useEffect(() => {
    if (!open) return
    pushModal(id)
    return () => removeModal(id)
  }, [open, id])

  const isBackdropTarget = (
    event: React.MouseEvent<HTMLDivElement> | React.PointerEvent<HTMLDivElement>
  ): boolean => {
    const target = event.target as Node | null
    return (
      target === event.currentTarget || (scrimRef.current !== null && target === scrimRef.current)
    )
  }

  const handlePointerDown = (
    event: React.MouseEvent<HTMLDivElement> | React.PointerEvent<HTMLDivElement>
  ) => {
    if (event.button !== 0) return
    pointerDownInsideRef.current = !isBackdropTarget(event)
  }

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const startedInside = pointerDownInsideRef.current
    pointerDownInsideRef.current = false
    if (event.button !== 0) return
    if (event.defaultPrevented) return
    if (!isBackdropTarget(event)) return
    if (startedInside) return
    if (!dismissibleRef.current || busyRef.current) return
    if (getTopModalId() !== id) return
    onCloseRef.current?.()
  }

  if (!open) return null

  const effectiveLabelledBy = labelledBy ?? ariaLabelledBy
  const effectiveDescribedBy = describedBy ?? ariaDescribedBy
  const backdropClasses = [
    'modal__backdrop',
    placement === 'end' ? 'modal__backdrop--end' : '',
    backdropClassName ?? '',
  ]
    .filter(Boolean)
    .join(' ')
  const dialogClasses = ['modal__dialog', className ?? ''].filter(Boolean).join(' ')

  return createPortal(
    <div
      className={backdropClasses}
      style={zIndex !== undefined ? { zIndex } : undefined}
      onPointerDown={handlePointerDown}
      onMouseDown={handlePointerDown}
      onClick={handleBackdropClick}
    >
      <div ref={scrimRef} className="modal__scrim" aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={effectiveLabelledBy}
        aria-describedby={effectiveDescribedBy}
        tabIndex={-1}
        className={dialogClasses}
      >
        {children}
      </div>
    </div>,
    document.body
  )
}

/** True when this modal is the topmost entry in the global modal stack. */
export function isTopModal(id: string): boolean {
  return getTopModalId() === id
}
