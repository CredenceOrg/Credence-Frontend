# Testing Guide

Credence Frontend uses [Vitest](https://vitest.dev/) with [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/) and [jsdom](https://github.com/jsdom/jsdom) to unit-test components and hooks.

Playwright browser tests cover key end-to-end flows and run against the Vite dev
server with a mocked Freighter wallet.

---

## Running Tests

```bash
npm run test          # single run (CI)
npm run test:watch    # watch mode (development)
npm run coverage      # single run with coverage report
npm run test:e2e      # Playwright browser tests
npm run typecheck     # type-check app, service worker, e2e specs and root configs
npm run typecheck:tests # type-check test files and stories (tsconfig.test.json)
```

### Type-checking

`npm run typecheck` runs four TypeScript projects:

- `tsconfig.json` — application source under `src/`
- `tsconfig.node.json` — root build and test config files
- `tsconfig.sw.json` — the service worker (`src/sw.ts`) with the `WebWorker` lib
- `tsconfig.e2e.json` — Playwright specs under `tests/**` and `playwright.config.ts`

`npm run typecheck:tests` remains available for the broader unit-test/story
project and is not part of `npm run typecheck`.

### Playwright end-to-end tests

The Playwright configuration starts the app with `E2E_MOCK_WALLET=true`. E2E
specs connect through the mock Freighter API and intercept application API
(`API_BASE_URL` in `src/api/client.ts`) and Stellar Horizon requests through the
shared typed fixture in `tests/fixtures/api.ts`, so they do not require a real
wallet extension or a backend service.

```bash
npx playwright install chromium   # one-time browser setup
npx playwright test tests/create-bond.spec.ts tests/withdraw-bond.spec.ts
```

#### Typed API fixture & scenario builders

Import `test`, `expect`, and builders from `./fixtures/api` instead of building
inline `page.route` JSON in specs:

```ts
import { buildBond, buildTrustScore, expect, test } from './fixtures/api'

test('renders dashboard', async ({ page, api }) => {
  api.mockHorizonBalance('5000.0000000')
  api.use({
    bonds: [buildBond({ id: 'bond-1', amount: '1000.00' })],
    trustScore: buildTrustScore({ score: 840, tier: 'gold' }),
  })
  api.fail('/activity/**', 500, { once: true })
  api.delay('/bonds', 150)

  await page.goto('/dashboard')
})
```

- `tests/fixtures/builders.ts` exports builders typed against the OpenAPI
  interfaces in `src/api/types.ts` (`Bond`, `BondList`, `TrustScore`,
  `TrustScoreHistory`, `Transaction`, `TransactionList`, `ActivityItem`,
  `ActivityList`, `Attestation`, `AttestationList`, and Horizon payloads). Any
  breaking schema change fails `npm run typecheck:tests` and `npm run typecheck`.
- `api.use({ bonds, trustScore, history, transactions, activity, attestations })`
  configures typed responses (lists, objects, or per-request factory functions
  receiving `{ cursor, limit, url }`).
- `api.fail(path, status, { method?, body?, once? })` overrides a route with an
  error status; use `once: true` to test error recovery and retry flows.
- `api.delay(path, ms, { method?, once? })` delays matching responses for loading
  and race-condition assertions.
- `api.mockHorizonBalance(balance)` and `api.mockHorizonTransaction(hash, tx, ops)`
  replace ad-hoc Horizon route mocks.
- `tests/helpers/wallet.ts` keeps UI wallet connection helpers
  (`connectMockWallet`).

`tests/create-bond.spec.ts` covers amount validation, the four-step bond wizard,
and back navigation with amount preservation. `tests/withdraw-bond.spec.ts`
covers early-withdrawal penalty details, confirmation, and cancellation.
`tests/dashboard.spec.ts` covers the trust gauge, bonds summary, activity
timeline, widget pinning/unpinning, empty states, and error + retry.
`tests/bond-detail.spec.ts` covers loading a bond by ID, 404 handling, server
error retry, and the withdraw dialog breakdown.

#### Wallet session lifecycle tests

New in this release: Playwright specs under `tests/wallet-session.spec.ts` drive
the mocked Freighter wallet through the full session lifecycle, including:

- **Idle warning and "Stay logged in"**: Uses `page.clock` to fast-forward time;
  the warning appears at the threshold and clicking "Stay logged in" resets it.
- **Idle expiry redirect**: Fast-forward past 15 minutes of inactivity redirects to
  `/signin` with the toast `'Logged out due to inactivity.'`.
- **Cross-tab teardown**: Two pages in the same browser context share a
  `BroadcastChannel`/`storage` message bus. Disconnecting in one tab tears down
  the session in the other with a cross-tab warning toast.
- **Network change teardown**: Switching the mock wallet's network via
  `setMockNetwork()` triggers a `network-change` message that tears down the
  session.
- **Re-auth prompt**: After the 15-minute re-auth threshold, gated actions (e.g.
  sign transaction) are blocked until the user confirms the re-auth prompt.
- **`?next=` return path**: The sign-in page honours `?next=/internal-path` for
  same-origin routes but rejects external URLs.

```bash
npx playwright test tests/wallet-session.spec.ts --repeat-each=5
```

---

## Configuration

All test configuration lives in the `test` block of [`vite.config.ts`](../vite.config.ts):

```ts
test: {
  environment: 'jsdom',   // browser-like DOM
  globals: true,           // auto-import describe/it/expect/vi
  setupFiles: ['./src/test/setup.ts'],
}
```

### Setup file

[`src/test/setup.ts`](../src/test/setup.ts) runs before every test file and extends Vitest's `expect` with jest-dom matchers (`toBeInTheDocument`, `toHaveAttribute`, etc.):

```ts
import '@testing-library/jest-dom'
```

### Path alias

The `@` alias resolves to `src/`, matching the app configuration. Use it freely in tests:

```ts
import AmountInput from '@/components/AmountInput'
import { useFocusTrap } from '@/hooks/useFocusTrap'
```

---

## File Naming

Co-locate test files with their source files using the `.test.tsx` / `.test.ts` suffix:

| Source                   | Test file                     |
| ------------------------ | ----------------------------- |
| `src/components/Foo.tsx` | `src/components/Foo.test.tsx` |
| `src/hooks/useBar.ts`    | `src/hooks/useBar.test.ts`    |

---

## Rendering Components

Use RTL's `render` directly. Wrap with `MemoryRouter` when the component uses React Router hooks or `<Link>`:

```tsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

function renderWithRouter(ui: React.ReactElement, { path = '/' } = {}) {
  return render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>)
}
```

---

## User Interactions

Prefer `userEvent` over `fireEvent` — it simulates full browser event sequences (pointer down → up → click, focus handling, etc.):

```ts
import userEvent from '@testing-library/user-event'

const user = userEvent.setup()
await user.type(screen.getByRole('textbox'), 'CONFIRM')
await user.click(screen.getByRole('button', { name: 'Submit' }))
await user.keyboard('{Escape}')
```

Use `fireEvent` only when you need to dispatch a specific low-level DOM event (e.g. `keydown` on a container element).

---

## Storybook Play Functions

Stories that document a state visually should also assert the interaction that produces it. Use `@storybook/test` (the same `userEvent`/`expect`/`within` API as RTL, plus jest-dom matchers) inside a story's `play` function and wrap each assertion in `step` so the Interactions panel names the behaviour, not the click:

```tsx
import { expect, fn, userEvent, waitFor, within } from '@storybook/test'

export const PlayPasteValidAddress: Story = {
  name: 'Play – paste a valid address',
  args: { value: '' },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('paste from the clipboard', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { readText: fn(async () => 'stellar:G…') },
      })
      await userEvent.click(canvas.getByRole('button', { name: /paste address/i }))
    })

    await step('the address is accepted', async () => {
      await waitFor(() => expect(canvas.getByRole('textbox')).toHaveValue('G…'))
    })
  },
}
```

Guidelines:

- Prefix play-function stories with `Play – ` and give them a `name` that describes the behaviour.
- Use a controlled harness (`useState`) when the component is controlled; otherwise the typed value never renders back.
- Stub browser APIs (`navigator.clipboard`) inside `play` — never rely on real permissions.
- Verify locally with `npm run storybook` (Interactions panel green) and `npm run build-storybook`; the stories compile as part of `tsc` too.
- Play functions currently cover `AddressInput` (paste sanitising, character counter, invalid message, clipboard denial) and `AmountInput` (sanitising/normalising, over-balance error, presets).

---

## Mocking

### `matchMedia`

jsdom does not implement `window.matchMedia`. Mock it in a `beforeAll` at the top of any test file that renders components using media queries or the `ThemeToggle`:

```ts
beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
})
```

### `localStorage`

Spy on `Storage.prototype` so tests stay isolated:

```ts
beforeEach(() => {
  const store: Record<string, string> = {}
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => store[key] ?? null)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, val) => {
    store[key] = String(val)
  })
})

afterEach(() => vi.restoreAllMocks())
```

### Clipboard

```ts
beforeEach(() => {
  const mockFn = vi.fn()
  // Use Object.defineProperty so the component's handlePaste sees our mock
  Object.defineProperty(navigator, 'clipboard', {
    writable: true,
    configurable: true,
    value: { readText: mockFn },
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  // Ensure navigator.clipboard is restored
  delete (navigator as any).clipboard
})

// **AddressInput-specific pattern**
// In AddressInput.test.tsx, extract the mock into a top-level variable
// for use in both paste-success and paste-fallback tests:
//   let clipboardReadTextMock: ReturnType<typeof vi.fn>
//   beforeEach(() => { clipboardReadTextMock = vi.fn(); ... })
```

### `requestAnimationFrame`

Hooks that use `requestAnimationFrame` for focus timing (e.g. `useFocusTrap`) should have it mocked to fire synchronously so tests don't need `waitFor`:

```ts
beforeEach(() => {
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0)
    return 0
  })
})

afterEach(() => vi.restoreAllMocks())
```

---

## Coverage

Run `npm run coverage` to generate a text summary and an `lcov` report.

Per-file thresholds are enforced in `vite.config.ts`. The current targets are:

| File                                       | Lines | Branches | Functions | Statements |
| ------------------------------------------ | ----- | -------- | --------- | ---------- |
| `src/api/client.ts`                        | 100%  | 100%     | 100%      | 100%       |
| `src/api/amount.ts`                        | 100%  | 100%     | 100%      | 100%       |
| `src/api/rateLimit.ts`                     | 95%   | 95%      | —         | —          |
| `src/api/validators.ts`                    | 95%   | 95%      | —         | —          |
| `src/api/operations.ts`                    | 100%  | 100%     | 100%      | 100%       |
| `src/components/AddressInput.tsx`          | 90%   | 90%      | —         | —          |
| `src/components/AmountInput.tsx`           | 100%  | 100%     | 100%      | 100%       |
| `src/components/Badge.tsx`                 | —     | 95%      | —         | —          |
| `src/components/BackToTop.tsx`             | 100%  | 100%     | 100%      | 100%       |
| `src/components/controls/Select.tsx`       | 100%  | 100%     | 100%      | 100%       |
| `src/components/controls/Toggle.tsx`       | 100%  | 100%     | 100%      | 100%       |
| `src/hooks/useLocalStorage.ts`             | 95%   | 95%      | —         | —          |
| `src/hooks/useReducedMotion.ts`            | —     | 90%      | —         | —          |
| `src/lib/bondPenalty.ts`                   | 95%   | 95%      | 95%       | —          |
| `src/lib/createBondFlowSteps.ts`           | 100%  | 100%     | 100%      | —          |
| **Money-adjacent mutation & storage libs** |       |          |           |            |
| `src/lib/mutationQueue.ts`                 | 95%   | 95%      | 95%       | 95%        |
| `src/lib/mutationGuard.ts`                 | 100%  | 100%     | 100%      | 100%       |
| `src/lib/idempotentOperation.ts`           | 95%   | 95%      | 95%       | 95%        |
| `src/lib/pendingTransactionsStorage.ts`    | 90%   | 90%      | 90%       | 90%        |

### Money-Adjacent Libraries

The mutation and storage libraries (`mutationQueue`, `mutationGuard`, `idempotentOperation`, `pendingTransactionsStorage`) handle financial operations, optimistic concurrency control, idempotency, and transaction persistence. High coverage thresholds (90-100%) ensure correctness of:

- **Balance version tracking** — optimistic concurrency control prevents stale balance updates
- **Duplicate prevention** — deduplication and idempotency guards block concurrent identical mutations
- **Input validation** — bond amounts and trust score addresses are bounded before expensive operations
- **Storage migration paths** — versioned schemas with deterministic upgrade paths

A build that misses a threshold exits with a non-zero code, which fails CI.

### Money-Critical API Modules

The API amount parser, rate limiter, runtime validators, and typed operation
wrappers are covered directly by per-file thresholds. Amount parsing and
operation wrappers require full coverage; rate limiting and response validation
require at least 95% line and branch coverage to protect USDC precision,
request throttling, and untrusted API data.

---

## Conventions

- **One `describe` per component or hook** — nest inner `describe` blocks for logical groups (rendering, callbacks, accessibility).
- **Plain-English `it` sentences** — `it('disables the confirm button until CONFIRM is typed')`.
- **Globals are auto-imported** — `describe`, `it`, `expect`, `vi`, `beforeEach`, `afterEach`, `beforeAll`, `afterAll` are available without importing, courtesy of `globals: true` in the config. Explicit imports are also fine and improve editor type-checking in edge cases.
- **Clean up after each test** — restore mocks with `vi.restoreAllMocks()` in `afterEach`; reset `document.body.style` or other global state you mutate.
- **No `__tests__` directories** — co-locate tests with source for easier navigation.
