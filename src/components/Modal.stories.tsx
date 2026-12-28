import type { Meta, StoryObj } from '@storybook/react'
import Modal from './Modal'
import type { ModalProps } from './Modal'

const meta: Meta<typeof Modal> = {
  title: 'Components/Modal',
  component: Modal,
  tags: ['autodocs'],
  argTypes: {
    onClose: { action: 'closed' },
  },
  args: {
    open: true,
    onClose: () => undefined,
  },
}

export default meta
type Story = StoryObj<typeof Modal>

function ModalBody({ title, description }: { title: string; description: string }) {
  return (
    <div
      style={{
        display: 'grid',
        gap: '0.75rem',
        minWidth: '18rem',
        padding: '1.25rem',
        borderRadius: '0.75rem',
        background: 'var(--credence-surface-card)',
        border: '1px solid var(--credence-border-default)',
      }}
    >
      <h2 id="modal-story-title" style={{ margin: 0, fontSize: '1.125rem' }}>
        {title}
      </h2>
      <p id="modal-story-description" style={{ margin: 0 }}>
        {description}
      </p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
        <button type="button" className="credence-button credence-button--secondary">
          Close
        </button>
      </div>
    </div>
  )
}

function renderModalStory(args: Partial<ModalProps>) {
  return (
    <Modal
      {...args}
      open={args.open ?? true}
      labelledBy="modal-story-title"
      describedBy="modal-story-description"
      className="modal-story-dialog"
    >
      <ModalBody
        title="Shared modal"
        description="A reusable modal primitive with focus trapping, scroll lock and stacking."
      />
    </Modal>
  )
}

export const Default: Story = {
  render: (args) => renderModalStory(args),
}

export const Busy: Story = {
  args: {
    busy: true,
  },
  render: (args) => renderModalStory(args),
}

export const Stacked: Story = {
  args: {
    open: true,
  },
  render: (args) => {
    const modalArgs = args
    return (
      <>
        <Modal
          {...modalArgs}
          labelledBy="stacked-modal-title-one"
          describedBy="stacked-modal-description-one"
          className="modal-story-dialog"
        >
          <div style={{ padding: '1.25rem', background: 'var(--credence-surface-card)' }}>
            <h2 id="stacked-modal-title-one" style={{ margin: 0 }}>
              Bottom modal
            </h2>
            <p id="stacked-modal-description-one" style={{ margin: 0 }}>
              This modal stays open beneath the stacked modal.
            </p>
          </div>
        </Modal>
        <Modal
          {...modalArgs}
          labelledBy="stacked-modal-title-two"
          describedBy="stacked-modal-description-two"
          className="modal-story-dialog"
        >
          <div style={{ padding: '1.25rem', background: 'var(--credence-surface-card)' }}>
            <h2 id="stacked-modal-title-two" style={{ margin: 0 }}>
              Top modal
            </h2>
            <p id="stacked-modal-description-two" style={{ margin: 0 }}>
              Escape and backdrop clicks are handled only by this topmost modal.
            </p>
          </div>
        </Modal>
      </>
    )
  },
}
