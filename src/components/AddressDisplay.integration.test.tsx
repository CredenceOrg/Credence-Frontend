import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import AddressDisplay from './AddressDisplay'
import AddressInput from './AddressInput'

// Mock dependencies
vi.mock('../hooks/useCopyToClipboard', () => ({
  default: () => ({ copy: vi.fn().mockResolvedValue(true), copied: false, reset: vi.fn() }),
}))

vi.mock('./ToastProvider', () => ({
  useToast: () => ({
    addToast: vi.fn(),
    removeToast: vi.fn(),
    removeAllToasts: vi.fn(),
    announce: vi.fn(),
  }),
}))

vi.mock('./QRScannerDialog', () => ({
  default: ({ open, onClose }: any) => (open ? <button onClick={onClose}>Close</button> : null),
}))

let mockAddressDisplay = 'short'
vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({ addressDisplay: mockAddressDisplay }),
}))

const VALID_KEY = 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H'

describe('AddressDisplay and AddressInput integration', () => {
  beforeEach(() => {
    window.localStorage.clear()
    mockAddressDisplay = 'short'
  })

  it('displays label in AddressDisplay after saving in AddressInput', async () => {
    const user = userEvent.setup()

    function IntegrationTest() {
      const [inputValue, setInputValue] = useState('')

      return (
        <div>
          <AddressInput
            id="input"
            value={inputValue}
            onChange={setInputValue}
            label="Enter Address"
          />
          <div data-testid="display-wrapper">
            <AddressDisplay address={inputValue} showLabel={true} />
          </div>
        </div>
      )
    }

    render(<IntegrationTest />)

    // Enter a valid address
    const input = screen.getByRole('textbox', { name: /enter address/i })
    await user.type(input, VALID_KEY)

    // Trigger the validated state
    await user.click(input)
    await user.tab()

    // Verify the echo appears (address is valid)
    expect(screen.getByText('Recognized:')).toBeInTheDocument()

    // Click Save button
    const saveBtn = screen.getByRole('button', { name: /^Save$/ })
    await user.click(saveBtn)

    // Enter a label
    const labelInput = screen.getByPlaceholderText(/give this address a name/i)
    await user.type(labelInput, 'TestAccount')

    // Submit the save
    const submitBtn = screen.getAllByRole('button', { name: /^Save$/ })[1]
    await user.click(submitBtn)

    // Wait for the ADDRESS_BOOK_UPDATED_EVENT to propagate and the display to update
    await waitFor(() => {
      const displayWrapper = screen.getByTestId('display-wrapper')
      expect(displayWrapper.textContent).toContain('TestAccount')
    })

    // Verify label is shown with separator
    expect(screen.getByTestId('display-wrapper')).toHaveTextContent('TestAccount · ')
  })

  it('updates AddressDisplay when address book changes from another AddressInput', async () => {
    const user = userEvent.setup()
    const SECOND_KEY = 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ'

    function TwoInputsDisplay() {
      const [input1Value, setInput1Value] = useState('')
      const [input2Value, setInput2Value] = useState(VALID_KEY)

      return (
        <div>
          <div>
            <label>Input 1</label>
            <AddressInput id="input1" value={input1Value} onChange={setInput1Value} />
          </div>
          <div>
            <label>Input 2</label>
            <AddressInput id="input2" value={input2Value} onChange={setInput2Value} />
          </div>
          <div data-testid="display1">
            <AddressDisplay address={input1Value} showLabel={true} />
          </div>
          <div data-testid="display2">
            <AddressDisplay address={input2Value} showLabel={true} />
          </div>
        </div>
      )
    }

    render(<TwoInputsDisplay />)

    // Enter address in Input 1 and save it
    const input1 = screen.getByRole('textbox', { name: /input 1/i })
    await user.type(input1, VALID_KEY)
    await user.click(input1)
    await user.tab()

    const saveBtn1 = screen.getByRole('button', { name: /^Save$/ })
    await user.click(saveBtn1)

    const labelInput1 = screen.getByPlaceholderText(/give this address a name/i)
    await user.type(labelInput1, 'Account1')

    const submitBtn1 = screen.getAllByRole('button', { name: /^Save$/ })[1]
    await user.click(submitBtn1)

    // Wait for Display 1 to show the label
    await waitFor(() => {
      expect(screen.getByTestId('display1')).toHaveTextContent('Account1')
    })

    // Now in Input 2, change to a different address and save it
    const input2 = screen.getByRole('textbox', { name: /input 2/i })
    await user.clear(input2)
    await user.type(input2, SECOND_KEY)
    await user.click(input2)
    await user.tab()

    // Find the new Save button (there might be multiple at this point)
    const saveBtns = screen.getAllByRole('button', { name: /^Save$/ })
    const newSaveBtn = saveBtns[saveBtns.length - 1]
    await user.click(newSaveBtn)

    const labelInput2 = screen.getByPlaceholderText(/give this address a name/i)
    await user.type(labelInput2, 'Account2')

    const submitBtns = screen.getAllByRole('button', { name: /^Save$/ })
    const submitBtn2 = submitBtns[submitBtns.length - 1]
    await user.click(submitBtn2)

    // Wait for Display 2 to show the label
    await waitFor(() => {
      expect(screen.getByTestId('display2')).toHaveTextContent('Account2')
    })

    // Verify Display 1 still shows its label
    expect(screen.getByTestId('display1')).toHaveTextContent('Account1')

    // Now change Input 1 back to VALID_KEY and verify Display 1 updates to show the label
    await user.clear(input1)
    await user.type(input1, VALID_KEY)

    await waitFor(() => {
      expect(screen.getByTestId('display1')).toHaveTextContent('Account1')
    })
  })

  it('syncs labels across multiple displays when showLabel prop changes', async () => {
    const user = userEvent.setup()

    function MultiDisplayTest() {
      const [showLabels, setShowLabels] = useState(true)

      return (
        <div>
          <button onClick={() => setShowLabels(!showLabels)}>Toggle Labels</button>
          <div data-testid="display1">
            <AddressDisplay address={VALID_KEY} showLabel={showLabels} />
          </div>
          <div data-testid="display2">
            <AddressDisplay address={VALID_KEY} showLabel={showLabels} />
          </div>
        </div>
      )
    }

    render(<MultiDisplayTest />)

    // First save the address with a label
    // We need to do this through localStorage since we can't interact with AddressInput in this component
    window.localStorage.setItem(
      'credence:address-book:v1:public:anonymous',
      JSON.stringify({
        schemaVersion: 1,
        entries: [
          {
            id: 'test-id',
            label: 'SharedLabel',
            address: VALID_KEY,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      })
    )

    // Trigger a re-render to pick up the address book change
    const toggleBtn = screen.getByRole('button', { name: /toggle labels/i })
    await user.click(toggleBtn)

    // Both displays should now show the label
    await waitFor(() => {
      expect(screen.getByTestId('display1')).toHaveTextContent('SharedLabel')
      expect(screen.getByTestId('display2')).toHaveTextContent('SharedLabel')
    })

    // Toggle off and verify labels are hidden
    await user.click(toggleBtn)

    // Both should not show labels now (but address still visible)
    const display1 = screen.getByTestId('display1')
    const display2 = screen.getByTestId('display2')

    expect(display1.textContent).not.toContain('SharedLabel · ')
    expect(display2.textContent).not.toContain('SharedLabel · ')
  })

  it('respects addressDisplay setting across both input echo and display label', async () => {
    const user = userEvent.setup()

    function DisplayModeTest() {
      const [inputValue, setInputValue] = useState('')

      return (
        <div>
          <AddressInput
            id="input"
            value={inputValue}
            onChange={setInputValue}
            label="Enter Address"
          />
          <div data-testid="display">
            <AddressDisplay address={inputValue} showLabel={true} />
          </div>
        </div>
      )
    }

    const { rerender } = render(<DisplayModeTest />)

    // Type a valid address
    const input = screen.getByRole('textbox', { name: /enter address/i })
    await user.type(input, VALID_KEY)
    await user.click(input)
    await user.tab()

    // Save it with a label
    const saveBtn = screen.getByRole('button', { name: /^Save$/ })
    await user.click(saveBtn)

    const labelInput = screen.getByPlaceholderText(/give this address a name/i)
    await user.type(labelInput, 'TestLabel')

    const submitBtn = screen.getAllByRole('button', { name: /^Save$/ })[1]
    await user.click(submitBtn)

    // Wait for label to appear
    await waitFor(() => {
      expect(screen.getByTestId('display')).toHaveTextContent('TestLabel')
    })

    // Now test with 'friendly' display mode
    mockAddressDisplay = 'friendly'
    rerender(<DisplayModeTest />)

    // The display should update to show friendly format with the label
    const display = screen.getByTestId('display')
    expect(display.textContent).toContain('TestLabel')
    expect(display.textContent).toContain('…')

    // Switch to 'full' mode
    mockAddressDisplay = 'full'
    rerender(<DisplayModeTest />)

    // Should now show full address
    expect(display.textContent).toContain('TestLabel')
    expect(display.textContent).toContain(VALID_KEY)
  })
})
