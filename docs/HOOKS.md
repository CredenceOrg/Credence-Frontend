# Hooks & Utilities Reference

A catalog of the reusable primitives in the Credence frontend: React hooks in
[`src/hooks/`](../src/hooks/) and framework-free helpers in [`src/lib/`](../src/lib/).

Reach for these before writing a new one — they encapsulate non-obvious behavior
(focus management, SSR guards, request cancellation, on-chain-aligned penalty math)
that is easy to get subtly wrong. Each entry lists the signature, parameters/return,
behavior notes, and a minimal usage example linking to source.

> **SSR & cleanup conventions used below**
>
> - **SSR-safe** means the primitive does no `window`/`document`/`navigator`/`localStorage`
>   work during render — DOM access is deferred to an effect or guarded by a
>   `typeof window === 'undefined'` check — so it is safe to import and call in
>   server-rendered or test environments.
> - **Cleanup** notes call out listeners, subscriptions, in-flight requests, or
>   timers that the primitive tears down on unmount/deactivate. Where a function
>   hands you a teardown handle, you own calling it.

## Contents

- [Hooks (`src/hooks/`)](#hooks-srchooks)
  - [`useFocusTrap`](#usefocustrap)
  - [`useDocumentTitle`](#usedocumenttitle)
  - [`useForwardRef`](#useforwardref)
  - [`useDebouncedValue`](#usedebouncedvalue)
  - [`useOnceMounted`](#useoncemounted)
  - [`useMediaQuery`](#usemediaquery)
  - [`useApiQuery`](#useapiquery)
  - [`useQuery`](#usequery)
  - [`useApiMutation`](#useapimutation)
  - [`useActivity`](#useactivity)
  - [`useAttestations`](#useattestations)
  - [`useBond`](#usebond)
  - [`useBonds`](#usebonds)
  - [`useTrustHistory`](#usetrusthistory)
  - [`useInfiniteQuery`](#useinfinitequery)
  - [`useBondMutation`](#usebondmutation)
  - [`useSettingsMutation`](#usesettingsmutation)
  - [`useNetworkMismatch`](#usenetworkmismatch)
  - [`useIdleTimeout`](#useidletimeout)
  - [`useUnlockReminders`](#useunlockreminders)
  - [`useRateLimitRemainingMs`](#useratelimitremainingms)
  - [`useAddressBook`](#useaddressbook)
  - [`useRecentLookups`](#userecentlookups)
  - [`usePinnedWidgets`](#usepinnedwidgets)
  - [`useLocalStorage`](#uselocalstorage)
  - [`useLocale`](#uselocale)
  - [`useSettingsBackup`](#usesettingsbackup)
  - [`useCopyToClipboard`](#usecopytoclipboard)
  - [`usePwaUpdate`](#usepwaupdate)
  - [`useRouteFocus`](#useroutefocus)
  - [`useRoutePrefetch`](#userouteprefetch)
  - [`useSeo`](#useseo)
  - [`useReducedMotion`](#usereducedmotion)
  - [`useReducedTransparency`](#usereducedtransparency)
  - [`useScrollPreserver`](#usescrollpreserver)
  - [`useScrollToTop`](#usescrolltotop)
  - [`useTrustScore`](#usetrustscore)
  - [`useUsdcBalance`](#useusdcbalance)
  - [`useWallet`](#usewallet)
  - [`useProductUpdates`](#useproductupdates)
  - [`useSmartBack`](#usesmartback)
  - [`useKeyboardShortcut`](#usekeyboardshortcut)
- [Utilities (`src/lib/`)](#utilities-srclib)
  - [`format`](#format--usdc-formatting)
  - [`stellar`](#stellar--address-validation)
  - [`tier`](#tier--trust-tiers)
  - [`bondPenalty`](#bondpenalty--duration-based-penalties)
  - [`penalty`](#penalty--status-based-penalties)
  - [`freighterClient`](#freighterclient--wallet-sdk-wrapper)
  - [`horizon`](#horizon--horizon-api-client)
  - [`safeOpenExternal`](#safeopenexternal--safe-windowopen-wrapper)

---

## Hooks (`src/hooks/`)

### `useFocusTrap`

Source: [`src/hooks/useFocusTrap.ts`](../src/hooks/useFocusTrap.ts) · Companion spec: [focus-patterns.md](focus-patterns.md)

```ts
function useFocusTrap(options: UseFocusTrapOptions): void

interface UseFocusTrapOptions {
  containerRef: RefObject<HTMLElement | null>
  isActive: boolean
  initialFocusRef?: RefObject<HTMLElement | null>
  returnFocusRef?: RefObject<HTMLElement | null>
  onEscape?: () => void
  returnFocusOnDeactivate?: boolean // default: true
}
```

Constrains keyboard focus to a container while active and restores it on deactivate — the
primitive behind modals, dialogs, and full-screen overlays.

**Parameters**

| Option                    | Required | Description                                                                                      |
| ------------------------- | :------: | ------------------------------------------------------------------------------------------------ |
| `containerRef`            |    ✓     | Element whose focusable descendants are trapped. No-op until `current` is set.                   |
| `isActive`                |    ✓     | Engage (`true`) / disengage (`false`) the trap; drives initial-focus and return-focus lifecycle. |
| `initialFocusRef`         |          | Element to focus on activation. Falls back to the first focusable element in the container.      |
| `returnFocusRef`          |          | Element to focus on deactivation. Falls back to whatever was focused before activation.          |
| `onEscape`                |          | Called on `Escape` (after `preventDefault`). You close the overlay (e.g. flip `isActive`).       |
| `returnFocusOnDeactivate` |          | When `false`, do not restore focus on deactivate. Default `true`.                                |

**Behavior notes**

- **Fresh querying:** focusable elements are recomputed on _every_ `Tab` press, not cached
  at activation — so controls that mount/unmount or toggle `disabled`/visibility while the
  trap is open are handled correctly.
- **`requestAnimationFrame` focus:** both the initial focus and the return focus are applied
  on the next animation frame, letting the overlay paint (or unmount) first so the target is
  actually focusable.
- **Wrapping:** `Tab` on the last element wraps to the first; `Shift+Tab` on the first (or
  when focus escaped the container) wraps to the last.
- **Visibility filter:** only visible elements (`offsetParent`/`getClientRects`) are
  considered; hidden inputs and `tabindex="-1"` are excluded.
- **Edge cases:** a container with no focusable elements traps nothing; a return target that
  was removed from the DOM is safely skipped.
- **SSR-safe / cleanup:** all DOM work runs inside `useEffect`; the `keydown` listener is
  always removed on deactivate/unmount.

```tsx
import { useRef } from 'react'
import { useFocusTrap } from '../hooks/useFocusTrap'

function ConfirmDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useFocusTrap({
    containerRef: dialogRef,
    isActive: open,
    initialFocusRef: confirmRef, // focus the primary action on open
    onEscape: onClose, // Escape requests a close
  })

  if (!open) return null
  return (
    <div ref={dialogRef} role="dialog" aria-modal="true">
      <button onClick={onClose}>Cancel</button>
      <button ref={confirmRef} onClick={onClose}>
        Confirm
      </button>
    </div>
  )
}
```

---

### `useDocumentTitle`

Source: [`src/hooks/useDocumentTitle.ts`](../src/hooks/useDocumentTitle.ts)

```ts
function useDocumentTitle(title: string, options?: UseDocumentTitleOptions): void

interface UseDocumentTitleOptions {
  brandSuffix?: boolean // default: true — append ` · Credence`
  restoreOnUnmount?: boolean // default: true — restore prior title on unmount
}

// Also exported: formatDocumentTitle(title, brandSuffix?), BRAND, BRAND_SEPARATOR, BRAND_SUFFIX
```

Sets `document.title` to a descriptive, branded title for the component's lifetime. Keeping
the title in sync with the route is an accessibility win — screen readers announce it on
navigation, and tabs/history/bookmarks become distinguishable.

**Behavior notes**

- Never double-applies the ` · Credence` suffix; an empty title resolves to just `Credence`.
- `formatDocumentTitle` is exported for testing/pre-computing titles without the effect.
- **SSR-safe / cleanup:** guarded by `typeof document === 'undefined'`; runs in an effect and
  restores the previous title on unmount (unless `restoreOnUnmount: false`).

```tsx
import { useDocumentTitle } from '../hooks/useDocumentTitle'

function Bond() {
  useDocumentTitle('Bond') // document.title === 'Bond · Credence'
  return <main>…</main>
}
```

---

### `useForwardRef`

Source: [`src/hooks/useForwardRef.ts`](../src/hooks/useForwardRef.ts)

```ts
function useForwardRef<T>(
  ref?: NestedRef<T>,
  initialValue: T | null = null
): MutableRefObject<T | null>

// Also exported:
setRef<T>(ref: NestedRef<T>, value: T | null): void

type ReactRef<T> = ForwardedRef<T> | MutableRefObject<T | null> | null | undefined
type NestedRef<T> = ReactRef<T> | NestedRef<T>[]
```

A custom hook that merges a local ref with external forwarded refs, solving the common
wrapper-component pattern where a component needs both internal access to a DOM node and
the ability to forward that node to a parent via `ref`, `React.forwardRef`, or a callback
ref. Supports deeply nested arrays of refs and cleans up on unmount.

**Parameters**

| Parameter      | Required | Description                                                                   |
| -------------- | :------: | ----------------------------------------------------------------------------- |
| `ref`          |          | A single ref, callback ref, or nested array of refs to synchronise. Optional. |
| `initialValue` |          | Initial value for the internal ref. Defaults to `null`.                       |

**Returns** a `MutableRefObject<T | null>` that the component attaches to its DOM node via JSX `ref`.

**Behavior notes**

- **Ref merging:** any time the internal ref changes (inside a `useIsomorphicLayoutEffect`),
  the value is propagated to every ref in the `ref` argument — object refs via `.current`,
  callback refs via invocation, and arrays recursively.
- **Cleanup:** on unmount, `null` is propagated to all provided refs, ensuring parent
  components do not hold stale node references.
- **Failing callbacks:** if a callback ref throws, the error is silently caught so that
  other refs in the same array are still updated.
- **Frozen/read-only objects:** assignments to read-only or frozen ref objects are
  silently skipped.
- **SSR-safe / cleanup:** uses `useLayoutEffect` in the browser and falls back to
  `useEffect` during SSR; the cleanup function propagates `null` on unmount.

```tsx
import { forwardRef, type ReactNode } from 'react'
import { useForwardRef } from '../hooks/useForwardRef'

interface FancyInputProps {
  label: string
  children?: ReactNode
}

const FancyInput = forwardRef<HTMLInputElement, FancyInputProps>(function FancyInput(
  { label, children },
  forwardedRef
) {
  const internalRef = useForwardRef<HTMLInputElement>(forwardedRef)

  return (
    <label>
      {label}
      <input ref={internalRef} />
      {children}
    </label>
  )
})
```

---

### `useDebouncedValue`

Source: [`src/hooks/useDebouncedValue.ts`](../src/hooks/useDebouncedValue.ts)

```ts
function useDebouncedValue<T>(value: T, delayMs: number, options?: UseDebouncedValueOptions): T

interface UseDebouncedValueOptions {
  setTimeoutImpl?: typeof setTimeout // default: global setTimeout (for tests / fake timers)
  clearTimeoutImpl?: typeof clearTimeout // default: global clearTimeout
}
```

Returns a debounced copy of `value` that only updates after the input has remained stable
for `delayMs` milliseconds. The single source of truth for search-input and filter debouncing
across the app — components should never call `setTimeout` directly for this purpose. Pairs
with `useDebouncedAutoSave` when a debounced _side effect_ is needed instead of a debounced
_value_.

**Parameters**

| Parameter | Required | Description                                                                                  |
| --------- | :------: | -------------------------------------------------------------------------------------------- |
| `value`   |    ✓     | The source value to debounce. Generics preserve reference identity when the value is stable. |
| `delayMs` |    ✓     | Debounce window in milliseconds. `<= 0` short-circuits to a synchronous pass-through.        |
| `options` |          | Optional `setTimeoutImpl` / `clearTimeoutImpl` injection for tests or alternate runtimes.    |

**Behavior notes**

- **Restart on change:** every change to `value` (or `delayMs`) cancels the prior timer and
  starts a fresh `delayMs` window, collapsing rapid bursts into the final value.
- **`delayMs <= 0` short-circuit:** when non-positive, the hook returns the raw `value`
  synchronously on every render — useful for tests and for consumer-controllable debounce
  windows (e.g. "Search immediately").
- **No unmount warnings:** the pending timer is always cleared on unmount, so a later
  `setState` on an unmounted component is impossible.
- **Referential stability:** when the input `value` reference is unchanged, the returned
  value is the same reference as the previous render — safe as a `useEffect` dependency.
- **Testable without mocking the import:** the optional `setTimeoutImpl` / `clearTimeoutImpl`
  injection lets individual tests assert that timers are scheduled and cleared without
  `vi.mock('@/hooks/useDebouncedValue')`. Errors from `clearTimeoutImpl` are swallowed so a
  broken test double cannot crash the render path.
- **SSR-safe / cleanup:** all timer work happens inside `useEffect`; the effect cleanup
  always clears the pending timer.

```tsx
import { useEffect, useState } from 'react'
import { useDebouncedValue } from '../hooks/useDebouncedValue'

function TrustLookupSearch() {
  const [query, setQuery] = useState('')
  // Settle for 300ms before triggering an API call so we don't slam the backend
  // on every keystroke.
  const debouncedQuery = useDebouncedValue(query, 300)

  useEffect(() => {
    if (debouncedQuery) searchAPI(debouncedQuery)
  }, [debouncedQuery])

  return <input value={query} onChange={(e) => setQuery(e.target.value)} />
}
```

---

### `useOnceMounted`

Source: [`src/hooks/useOnceMounted.ts`](../src/hooks/useOnceMounted.ts)

```ts
function useOnceMounted(callback: () => void | (() => void)): void
```

Runs the provided callback exactly once per component mount, even under React 18 StrictMode
where effects are intentionally double-invoked in development. Use this for actions that should
fire **once and only once** when a component becomes alive — analytics page views, one-shot
feature flags, telemetry, single-run side effects.

**Parameters**

| Parameter  | Required | Description                                                                                                                     |
| ---------- | :------: | ------------------------------------------------------------------------------------------------------------------------------- |
| `callback` |    ✓     | Function invoked on mount. May return a cleanup function, which will be invoked on unmount (or StrictMode's simulated unmount). |

**Behavior notes**

- **StrictMode-safe:** React 18 StrictMode in development intentionally mounts → unmounts →
  remounts every component to surface lifecycle bugs. A `calledRef` guard persists across
  that simulated unmount, so the callback only fires **once** despite the double-invoke.
- **True remount rebinds:** a true unmount followed by a remount (different component
  instance) starts fresh and fires the callback again — the right semantics for "run once
  per lifetime of _this_ instance".
- **Latest callback wins:** the `callback` is captured via a ref that is refreshed every
  render, so callers do not need to wrap it in `useCallback` or include it in dependency
  arrays.
- **Optional cleanup:** if the callback returns a function, it is stored and invoked on
  unmount. Under StrictMode, cleanup also runs on the simulated unmount, but the callback
  itself still only fires once.
- **Synchronous errors propagate** out of the mount effect — wrap your callback in a
  `try/catch` if swallowing is desired.
- **SSR-safe / cleanup:** runs inside `useEffect`; the cleanup function returned by the
  callback is invoked on unmount.

```tsx
import { useOnceMounted } from '../hooks/useOnceMounted'

function BondPage() {
  // Fires exactly once when BondPage mounts, even under StrictMode's
  // double-invoke, and never again while the page stays mounted.
  useOnceMounted(() => {
    analytics.track('route_view', { route: 'bond' })
  })

  return <main>…</main>
}
```

---

### `useMediaQuery`

Source: [`src/hooks/useMediaQuery.ts`](../src/hooks/useMediaQuery.ts)

```ts
function useMediaQuery(query: string): boolean
function useIsMobile(): boolean // shorthand: (max-width: 767px)
```

Subscribes to a CSS media query and returns whether it currently matches. The exported
breakpoint helper `useIsMobile` wraps the 768 px mobile threshold used throughout the app.

**Parameters**

| Parameter | Required | Description                                                  |
| --------- | :------: | ------------------------------------------------------------ |
| `query`   |    ✓     | A valid CSS media query string, e.g. `'(max-width: 767px)'`. |

**Behavior notes**

- Returns `false` during SSR or when `window.matchMedia` is unavailable — no crash.
- Uses a lazy `useState` initializer to read the initial match synchronously on first render,
  eliminating any flash of wrong state.
- Subscribes via `addEventListener('change', …)` with optional chaining, mirroring the
  pattern in `SettingsContext`.
- **SSR-safe / cleanup:** all DOM work is guarded; the `change` listener is removed on unmount
  or when the query string changes.

```tsx
import { useMediaQuery, useIsMobile } from '../hooks/useMediaQuery'

// Generic usage
const isWide = useMediaQuery('(min-width: 1024px)')

// Breakpoint helper
function ActivityCard() {
  const isMobile = useIsMobile()
  return <h2>{isMobile ? 'Recent Activity' : 'Recent Activity Timeline'}</h2>
}
```

---

### `useApiQuery`

Source: [`src/hooks/useApiQuery.ts`](../src/hooks/useApiQuery.ts) · Built on [`apiFetch`](../src/api/client.ts)

```ts
function useApiQuery<T>(path: string, options?: UseApiQueryOptions): UseApiQueryResult<T>

interface UseApiQueryOptions {
  enabled?: boolean // default: true
  refetchOnReconnect?: boolean // default: true
  refetchOnWindowFocus?: boolean // default: true
  staleTimeMs?: number // default: WIDGET_CACHE_DEFAULTS.STALE_TIME_MS (30 000)
}

interface UseApiQueryResult<T> {
  data: T | undefined
  isLoading: boolean
  error: ApiError | null
  isStale: boolean
  refetch: () => Promise<void>
}

// Also exported: invalidateApiQuery(path), clearApiQueryCache()
```

Type-safe, cache-aware wrapper around `apiFetch` for GET requests. Caches responses keyed by API path and serves cached data within the configured `staleTime`. Abolishes the repetitive abort-controller / mounted-ref boilerplate that domain hooks (`useTrustScore`, `useTransactions`) currently manage by hand.

**Parameters**

| Option                 | Required | Description                                                                                                     |
| ---------------------- | :------: | --------------------------------------------------------------------------------------------------------------- |
| `path`                 |    ✓     | API path passed to `apiFetch` (e.g. `'/trust-score/GABC…'`).                                                    |
| `enabled`              |          | Set `false` to skip the initial fetch. Default `true`.                                                          |
| `refetchOnReconnect`   |          | Revalidate stale data when the browser reconnects. Default `true`.                                              |
| `refetchOnWindowFocus` |          | Revalidate stale data when the tab becomes visible. Default `true`; throttled to once every 5 seconds per hook. |
| `staleTimeMs`          |          | Time in ms before cached data is considered stale. Default `30 000`.                                            |

**Behavior notes**

- **Cache:** in-memory `Map` keyed by `path`. Cached data is served synchronously on mount (no loading flash). Cache entries are shared across all hook instances — mounting a second component with the same path reuses the cached result.
- **Stale-while-revalidate:** when data is within `staleTimeMs`, the hook returns it directly and skips the network call. `refetch()` always bypasses stale-time checks and hits the network.
- **`isStale`:** set to `true` when the current `data` is older than `staleTimeMs`. Useful for showing a subtle "refreshing" indicator without a full loading spinner.
- **Abort safety:** in-flight requests are aborted when the component unmounts or when `refetch()` is called again (superseded). Stale responses and `AbortError`s are silently discarded.
- **Offline-safe:** when `navigator.onLine` is `false`, the hook skips the fetch and sets `isLoading: false`.
- **Reconnect / tab visibility:** by default, stale or missing data is revalidated in the background when the browser comes back online or the tab becomes visible. Set `refetchOnReconnect` or `refetchOnWindowFocus` to `false` to disable either behavior; focus-triggered checks are throttled per hook instance.
- **Race-condition protection:** run IDs guarantee only the latest triggered fetch updates component state.
- **Manual invalidation:** call `invalidateApiQuery(path)` to evict a single entry (the next mount/refetch will re-fetch). Call `clearApiQueryCache()` to wipe everything (useful in tests).
- **SSR-safe / cleanup:** all DOM/navigator checks are guarded; the active `AbortController` is aborted on unmount.

```tsx
import { useApiQuery } from '../hooks/useApiQuery'
import type { TrustScore } from '../api/types'

function TrustScoreCard({ address }: { address: string }) {
  const { data, isLoading, error, isStale, refetch } = useApiQuery<TrustScore>(
    `/trust-score/${address}`
  )

  if (isLoading) return <p>Loading…</p>
  if (error) {
    return (
      <p role="alert">
        {error.message} <button onClick={refetch}>Retry</button>
      </p>
    )
  }

  return (
    <div>
      {isStale && <span className="stale-badge">Refreshing…</span>}
      <p>Score: {data?.score}</p>
    </div>
  )
}
```

---

### `useQuery`

Source: [`src/hooks/useQuery.ts`](../src/hooks/useQuery.ts)

```ts
function useQuery<T>(queryFn: () => Promise<T>, options?: UseQueryOptions): UseQueryResult<T>

interface UseQueryOptions {
  enabled?: boolean // default: true
}

interface UseQueryResult<T> {
  data: T | undefined
  isLoading: boolean
  error: Error | null
  refetch: () => Promise<void>
}
```

A custom hook that wraps an asynchronous query function to fetch and manage data state.

**Parameters**

| Option    | Required | Description                                                    |
| --------- | :------: | -------------------------------------------------------------- |
| `queryFn` |    ✓     | An asynchronous function returning a Promise.                  |
| `enabled` |          | Set to `false` to prevent the initial request. Default `true`. |

**Behavior notes**

- **Offline-safe:** both the initial query execution and subsequent `refetch` are disabled when offline (using `window.navigator.onLine`).
- **Safe state updates:** uses component lifecycle checks to safely ignore state updates if the component unmounts before the asynchronous query finishes.
- **Race-condition protection:** uses run IDs to guarantee that only the latest triggered fetch updates the component state.
- **SSR-safe / cleanup:** all DOM/navigator checks are guarded for server-rendered environments; active promises do not trigger state updates on unmount.

```tsx
import { useQuery } from '../hooks/useQuery'
import { apiFetch } from '../api/client'

function MyComponent() {
  const { data, isLoading, refetch } = useQuery(() => apiFetch('/data'))

  return (
    <div>
      <button onClick={refetch} disabled={isLoading}>
        Refresh
      </button>
      {isLoading ? <p>Loading...</p> : <p>Data: {JSON.stringify(data)}</p>}
    </div>
  )
}
```

---

### `useApiMutation`

Source: [`src/hooks/useApiMutation.ts`](../src/hooks/useApiMutation.ts)

```ts
function useApiMutation<TData, TVariables, TContext = unknown>(
  options: UseApiMutationOptions<TData, TVariables, TContext>
): UseApiMutationResult<TData, TVariables, TContext>
```

A lightweight mutation wrapper for API calls that supports optimistic updates and rollback helpers.

**Parameters**

| Option        | Required | Description                                                                            |
| ------------- | :------: | -------------------------------------------------------------------------------------- |
| `mutationFn`  |    ✓     | The async mutation function to execute.                                                |
| `onMutate`    |          | Runs before the request and can apply optimistic local state via the supplied helpers. |
| `onSuccess`   |          | Runs after a successful mutation.                                                      |
| `onError`     |          | Runs after a failed mutation.                                                          |
| `onSettled`   |          | Runs after either outcome.                                                             |
| `initialData` |          | Initial value for `data`.                                                              |

**Behavior notes**

- `onMutate` receives `setData` and `rollback` helpers so callers can immediately update local state and revert it if the request fails.
- `mutateAsync` returns the server result or throws the mutation error after rollback.
- The hook exposes `status`, `isPending`, `isError`, `isSuccess`, and `reset` for simple UI state handling.

```tsx
import { useApiMutation } from '../hooks/useApiMutation'

function SaveProfile() {
  const mutation = useApiMutation({
    mutationFn: (nextName: string) =>
      apiFetch('/profile', { method: 'PATCH', body: { name: nextName } }),
    onMutate: (name, { setData }) => {
      setData((current) => ({ ...(current ?? {}), name }))
    },
  })

  return <button onClick={() => void mutation.mutateAsync('Ada')}>Save</button>
}
```

---

### `useActivity`

Source: [`src/hooks/useActivity.ts`](../src/hooks/useActivity.ts)

```ts
function useActivity(address: string): UseActivityResult

interface UseActivityResult {
  data: ActivityItem[]
  isLoading: boolean
  error: ApiError | null
  refetch: () => void
}
```

Manually fetches `GET /activity/:address` and returns the activity timeline for that Stellar
address. It does not fetch on mount or when the address changes; call `refetch()` after the
user submits a lookup. An empty address is a no-op. It has no shared query cache or identity
scope.

**Behavior notes**

- Starting a request aborts the previous one. Stale responses and intentional aborts are
  ignored; failed requests clear the data and set `error`.
- The request is aborted on unmount.

```tsx
const { data, isLoading, error, refetch } = useActivity(address)
```

---

### `useAttestations`

Source: [`src/hooks/useAttestations.ts`](../src/hooks/useAttestations.ts) · Uses
[`useApiQuery`](#useapiquery) and [`useApiMutation`](#useapimutation)

```ts
function useAttestations(): UseAttestationsResult

interface UseAttestationsResult {
  items: ActivityItem[]
  isLoading: boolean
  isLoadingMore: boolean
  hasMore: boolean
  error: ApiError | null
  isSubmitting: boolean
  submitError: Error | null
  refetch: () => Promise<void>
  loadMore: () => Promise<void>
  submitAttestation: (
    payload: AttestationPayload,
    options?: SubmitAttestationOptions
  ) => Promise<Attestation>
}

interface SubmitAttestationOptions {
  idempotencyKey?: string
}
```

Loads `GET /attestations?limit=100`, maps the results to activity timeline items, and supports
cursor-based loading of older results. Submitting calls `POST /attestations` and inserts an
optimistic timeline item, replacing it on success or rolling it back on failure. The first
page is cached by API path and `identityKey` (`${network}:${address || 'anonymous'}`), so
network or wallet changes do not reuse another identity's data. Successful submissions
invalidate that scoped cache entry.

```tsx
const { items, hasMore, loadMore, submitAttestation } = useAttestations()
```

---

### `useBond`

Source: [`src/hooks/useBond.ts`](../src/hooks/useBond.ts)

```ts
function useBond(id: string | undefined): UseBondResult

interface UseBondResult {
  data: Bond | null
  isLoading: boolean
  error: ApiError | null
  refetch: () => void
}
```

Automatically loads one bond by ID via `GET /bonds/:id` when an ID is supplied. This is a
direct request with no shared query cache or wallet identity key.

**Behavior notes**

- Changing the ID or calling `refetch()` aborts the prior request; the request is also
  aborted on unmount. Failed requests clear `data` and populate `error`.
- An absent or blank ID clears the result without making a request.

```tsx
const { data: bond, isLoading, error, refetch } = useBond(bondId)
```

---

### `useBonds`

Source: [`src/hooks/useBonds.ts`](../src/hooks/useBonds.ts) · Uses
[`useApiQuery`](#useapiquery)

```ts
function useBonds(options?: UseBondsOptions): UseBondsResult

interface UseBondsOptions {
  enabled?: boolean // default: true; a connected wallet is still required
}

interface UseBondsResult {
  data: Bond[]
  isLoading: boolean
  error: ApiError | null
  refetch: () => Promise<void>
}
```

Fetches up to 100 bonds from `GET /bonds?limit=100`. A connected wallet is required, and
`enabled: false` skips fetching. The shared API cache is scoped by
`identityKey: "${network}:${address}"`, preventing data reuse across wallet or network
changes. Invalid or negative bond amounts cause the hook to return an empty list and an
`ApiError`.

```tsx
const { data: bonds, isLoading, error, refetch } = useBonds()
```

---

### `useTrustHistory`

Source: [`src/hooks/useTrustHistory.ts`](../src/hooks/useTrustHistory.ts)

```ts
function useTrustHistory(address: string, enabled?: boolean): UseTrustHistoryResult

interface UseTrustHistoryResult {
  data: TrustScoreHistoryPoint[]
  isLoading: boolean
  error: ApiError | null
  refetch: () => void
}
```

Loads `GET /trust-score/:address/history` for a valid Stellar address. Fetches on mount and
when `address` or `enabled` changes; `enabled` defaults to `true`. It makes a direct request
and does not use a shared cache or identity key. Invalid addresses or a disabled query clear
the results without a request. Responses are validated, clamped to the supported score
range, and sorted by recording time.

**Cleanup:** aborts an in-flight request on unmount or when a later request supersedes it.

```tsx
const { data: points, isLoading, error, refetch } = useTrustHistory(address)
```

---

### `useInfiniteQuery`

Source: [`src/hooks/useInfiniteQuery.ts`](../src/hooks/useInfiniteQuery.ts)

```ts
function useInfiniteQuery<TItem, TCursor>(options: {
  queryKey: string
  fetchPage: (
    cursor: TCursor | null,
    options: { signal: AbortSignal }
  ) => Promise<{
    items: TItem[]
    nextCursor: TCursor | null
  }>
}): InfiniteQueryState<TItem>

interface InfiniteQueryState<TItem> {
  data: TItem[]
  status: 'idle' | 'loading' | 'success' | 'error'
  error: Error | null
  hasNextPage: boolean
  isFetchingNextPage: boolean
  fetchNextPage: () => Promise<void>
  refetch: () => Promise<void>
}
```

Fetches the first page on mount, then appends subsequent pages when `fetchNextPage()` is
called. `queryKey` and the cursor prevent the same page from being requested more than once
per hook instance; this hook does not keep a shared cache. A rejected page sets `error` and
allows that page to be retried.

Each `queryKey` (and each `refetch()`) starts a new generation: the previous generation's
in-flight `AbortSignal` is aborted, its requested cursors are discarded, and `data`, the
cursor, `hasNextPage`, `error` and `status` are reset before the new first page loads. Late
pages that resolve after being superseded are ignored, so data from one wallet, network or
filter is never shown under or merged into another key's list. `fetchPage` receives that
generation's `AbortSignal` as a second argument (callers that ignore it keep working) and is
held in a ref, so an inline fetcher with a new identity per render does not retrigger loading;
only `queryKey` does. Requests are aborted on unmount as well. `refetch()` resets exactly like
a key change and loads the first page again — the recovery path after a first-page error.

```tsx
const query = useInfiniteQuery({
  queryKey: 'directory',
  fetchPage: (cursor, { signal }) => fetchDirectoryPage(cursor, signal),
})
```

---

### `useBondMutation`

Source: [`src/hooks/useBondMutation.ts`](../src/hooks/useBondMutation.ts)

```ts
function useBondMutation(): UseBondMutationResult

interface UseBondMutationResult {
  createBond: (
    params: CreateBondParams,
    signal?: AbortSignal
  ) => Promise<MutationResult<CreateBondResult>>
  withdrawBond: (
    params: WithdrawBondParams,
    signal?: AbortSignal
  ) => Promise<MutationResult<WithdrawBondResult>>
  isCreating: boolean
  isWithdrawing: boolean
  createError: MutationResult<CreateBondResult> | null
  withdrawError: MutationResult<WithdrawBondResult> | null
}

interface CreateBondParams {
  amountUsdc: number
  durationDays: number
  balanceVersion?: number
}

interface WithdrawBondParams {
  bondId: string
  expectedAmount?: number
  balanceVersion?: number
}
```

Creates or withdraws a USDC bond by building a Stellar transaction, requesting a Freighter
signature, and submitting it to Horizon. Both operations require a connected wallet and
return a discriminated `MutationResult`; inspect `ok` rather than expecting a thrown error.
Concurrent operations for the same wallet (create) or bond ID (withdraw) are deduplicated.
There are no optimistic balance updates or automatic retries. Optional `AbortSignal`s cancel
work where supported.

```tsx
const { createBond, isCreating, createError } = useBondMutation()
const result = await createBond({ amountUsdc: 100, durationDays: 90 })
```

---

### `useSettingsMutation`

Source: [`src/hooks/useSettingsMutation.ts`](../src/hooks/useSettingsMutation.ts) · Uses
[`useApiMutation`](#useapimutation)

```ts
function useSettingsMutation(): UseApiMutationResult<void, SettingsBlob>
```

Provides the standard API mutation state and `mutateAsync(settings)` for saving a complete
`SettingsBlob` through `updateSettings`. Network failures are queued for offline replay by
the settings API helper; validation and other non-network errors remain mutation errors.

```tsx
const settingsMutation = useSettingsMutation()
await settingsMutation.mutateAsync(settings)
```

---

### `useNetworkMismatch`

Source: [`src/hooks/useNetworkMismatch.ts`](../src/hooks/useNetworkMismatch.ts)

```ts
function useNetworkMismatch(): NetworkMismatchState

interface NetworkMismatchState {
  mismatch: boolean
  expected: string
  actual: string
}
```

Compares the selected app network from `SettingsContext` with the connected Freighter
network. Returns display labels and sets `mismatch` only when both networks are known and
differ. Reads context only; it performs no requests, storage writes, or other side effects.

```tsx
const { mismatch, expected, actual } = useNetworkMismatch()
```

---

### `useIdleTimeout`

Source: [`src/hooks/useIdleTimeout.ts`](../src/hooks/useIdleTimeout.ts)

```ts
function useIdleTimeout(options: UseIdleTimeoutOptions): void

interface UseIdleTimeoutOptions {
  timeoutMs: number
  onIdle: () => void
  onActivity?: () => void
  setTimeoutImpl?: typeof setTimeout
  clearTimeoutImpl?: typeof clearTimeout
}
```

Calls `onIdle` after `timeoutMs` without activity. Mouse movement, keyboard and mouse input,
touch, scrolling, wheel events, and the document becoming visible call `onActivity` (if
provided) and restart the timer. A non-positive timeout or server rendering leaves the hook
inactive.

**Cleanup:** removes all DOM listeners and clears the pending timer on unmount or when the
timeout changes.

```tsx
useIdleTimeout({ timeoutMs: 15 * 60_000, onIdle: disconnectWallet })
```

---

### `useUnlockReminders`

Source: [`src/hooks/useUnlockReminders.ts`](../src/hooks/useUnlockReminders.ts)

```ts
function useUnlockReminders(): void
```

When unlock reminders are enabled in settings and browser notification permission is
granted, reads the connected wallet's bonds and posts a local notification 24 hours before
each unlock (deferred through configured quiet hours). It checks immediately and then every
minute while active. Delivered reminder keys are stored in localStorage under
`credence:unlock-reminders:notified` to avoid notifying twice. No bond query or timer runs
when the setting is off or permission is not granted.

**Cleanup:** clears the polling interval when the hook deactivates or unmounts.

```tsx
function UnlockReminderScheduler() {
  useUnlockReminders()
  return null
}
```

---

### `useRateLimitRemainingMs`

Source: [`src/hooks/useRateLimit.ts`](../src/hooks/useRateLimit.ts)

```ts
function useRateLimitRemainingMs(): number
```

Returns the remaining milliseconds in the active API rate-limit window. Subscribes to rate
limit notifications from the API client and re-reads the value every 250 ms while a window
is active. The interval and subscription are cleaned up when no longer needed or on unmount.

```tsx
const remainingMs = useRateLimitRemainingMs()
```

---

### `useAddressBook`

Source: [`src/hooks/useAddressBook.ts`](../src/hooks/useAddressBook.ts)

```ts
function useAddressBook(): {
  entries: AddressBookEntry[]
  addEntry: (label: string, address: string) => AddressBookMutationResult
  updateEntry: (id: string, label: string, address: string) => AddressBookMutationResult
  removeEntry: (id: string) => void
  replaceEntries: (entries: AddressBookEntry[]) => void
  maxEntries: number
}
```

Manages a validated address book scoped to the current wallet and network. The v1 storage
key is `credence:address-book:v1:<network>:<wallet-address>` (using `public` and `anonymous`
when values are absent); reads can migrate the legacy key
`credence:address-book:<network>:<wallet-address>`. Entries are capped at 50. Add and update
return `{ ok, entry }` or `{ ok, error }`; writes dispatch a same-tab update event so other
instances stay synchronized. Changing wallet or network reloads that scope.

```tsx
const { entries, addEntry, removeEntry, maxEntries } = useAddressBook()
```

---

### `useRecentLookups`

Source: [`src/hooks/useRecentLookups.ts`](../src/hooks/useRecentLookups.ts)

```ts
function useRecentLookups(): [
  RecentLookupItem[],
  (next: RecentLookupItem[]) => void,
  (address: string) => void,
]
```

Returns recent Stellar lookups, a setter, and a remove-by-address function. Storage prefers
the versioned key `credence:recent-lookups:v1` and migrates from
`credence:recent-lookups` when needed. Writes update both keys for rollback compatibility;
storage helpers validate entries and keep at most five.

```tsx
const [recent, setRecent, removeRecent] = useRecentLookups()
```

---

### `usePinnedWidgets`

Source: [`src/hooks/usePinnedWidgets.ts`](../src/hooks/usePinnedWidgets.ts)

```ts
function usePinnedWidgets(): {
  pinned: string[]
  togglePin: (slug: string) => void
  isPinned: (slug: string) => boolean
  move: (slug: string, delta: number) => void
}
```

Persists pinned widget slugs in localStorage under `credence:pinned_widgets`, de-duplicates
them, and caps the list at four. `togglePin` adds or removes a slug; `move` reorders an
existing slug by a relative delta. Invalid stored data is treated as an empty list.

```tsx
const { pinned, togglePin, isPinned, move } = usePinnedWidgets()
```

---

### `useLocalStorage`

Source: [`src/hooks/useLocalStorage.ts`](../src/hooks/useLocalStorage.ts)

```ts
function useLocalStorage<T>(key: string, initialValue: T): [T, (value: T) => void, LocalStorageMeta]

type LocalStorageMeta = {
  error: Error | null
  loading: boolean
  stale: boolean
  permissionGranted: boolean
  retry: () => void
}
```

Persists a typed JSON value under the caller-provided key. The initial value is used when
the key is absent, its JSON is invalid, or storage is unavailable; valid falsy values are
preserved. The setter updates React state and localStorage and dispatches a storage event
for synchronization. The hook is SSR-safe; the meta object exposes write errors, permission
state, and `retry`.

```tsx
const [dismissed, setDismissed, storage] = useLocalStorage('notice-dismissed', false)
```

---

### `useLocale`

Source: [`src/hooks/useLocale.ts`](../src/hooks/useLocale.ts)

```ts
function useLocale(): UseLocaleResult

interface UseLocaleResult {
  locale: SupportedLocale
  setLocale: (next: SupportedLocale) => Promise<void>
  isLoading: boolean
}
```

Manages the active i18next locale and lazy-loads its translation bundle before switching.
The selected locale is persisted under `credence:locale`; unsupported or unreadable values
fall back to English. Mount once near the application root. A bundle-load failure is logged
by the loader and does not reject `setLocale`.

```tsx
const { locale, setLocale, isLoading } = useLocale()
await setLocale('es')
```

---

### `useSettingsBackup`

Source: [`src/hooks/useSettingsBackup.ts`](../src/hooks/useSettingsBackup.ts)

```ts
function useSettingsBackup(options: UseSettingsBackupOptions): {
  fileInputRef: { current: HTMLInputElement | null }
  importPreview: SettingsBlob | null
  importError: string | null
  importConfirmOpen: boolean
  importFileName: string | null
  diffs: SettingsDiff[]
  resetImportState: () => void
  handleExport: () => void
  handleFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void
  handleImportConfirm: () => void
  handleImportCancel: () => void
}

interface UseSettingsBackupOptions {
  currentSettings: SettingsPayload
  onImportConfirm: (payload: SettingsPayload) => void
}
```

Provides settings export and import handlers, a file input ref, import preview/error and
confirmation state, and a list of changes from current settings. Export downloads
`credence-settings.json`; import reads a selected JSON file, validates and normalizes it,
then waits for `handleImportConfirm()` to pass the settings to `onImportConfirm`. It does
not persist settings itself; it displays success/info toasts and performs no network calls.

```tsx
function SettingsBackupInput({ currentSettings, onImportConfirm }: UseSettingsBackupOptions) {
  const backup = useSettingsBackup({ currentSettings, onImportConfirm })
  return (
    <input
      ref={backup.fileInputRef}
      type="file"
      accept="application/json"
      onChange={backup.handleFileChange}
    />
  )
}
```

---

### `useCopyToClipboard`

Source: [`src/hooks/useCopyToClipboard.ts`](../src/hooks/useCopyToClipboard.ts)

```ts
function useCopyToClipboard(options?: UseCopyOptions): {
  copy: (text: string) => Promise<boolean>
  copied: boolean
  reset: () => void
}

interface UseCopyOptions {
  timeoutMs?: number // default: 2000
  setTimeoutImpl?: typeof setTimeout
  clearTimeoutImpl?: typeof clearTimeout
}
```

Copies text using the Clipboard API, falling back to a temporary hidden textarea when
needed. `copy()` resolves to `true` on success and `false` for empty text or a failed copy.
The `copied` flag resets after `timeoutMs`; `reset()` clears it immediately.

**Cleanup:** clears its timeout on unmount.

```tsx
import useCopyToClipboard from '../hooks/useCopyToClipboard'

const { copy, copied } = useCopyToClipboard()
await copy(address)
```

---

### `usePwaUpdate`

Source: [`src/hooks/usePwaUpdate.ts`](../src/hooks/usePwaUpdate.ts)

```ts
function usePwaUpdate(): PwaUpdateState

interface PwaUpdateState {
  needRefresh: boolean
  isUpdateDeferred: boolean
  updateError: string | null
  applyUpdate: () => Promise<void>
}
```

Registers the service worker immediately and reports when a new version is ready. Calling
`applyUpdate()` activates it and reloads the page; if mutations are pending, the update is
deferred until the global mutation manager reports that they have settled. Registration
and update failures are exposed as `updateError`.

**Cleanup:** unregisters its mutation-manager listener and clears the update callback on
unmount.

```tsx
const { needRefresh, isUpdateDeferred, updateError, applyUpdate } = usePwaUpdate()
```

---

### `useRouteFocus`

Source: [`src/hooks/useRouteFocus.ts`](../src/hooks/useRouteFocus.ts)

```ts
function useRouteFocus(options?: UseRouteFocusOptions): void

interface UseRouteFocusOptions {
  delayMs?: number // default: RouteAnnouncer delay (100 ms)
  mainId?: string // default: 'main-content'
}
```

On pathname changes, moves focus to the route's first `h1`, or to the main content
container if there is no heading. It intentionally does not move focus on initial mount or
when only the query string or hash changes. If a lazy route has not rendered its heading,
a temporary `MutationObserver` focuses it when it appears.

**Cleanup:** clears the delay and safety-cap timers and disconnects the observer on the next
route change or unmount.

```tsx
function RouteFocusManager() {
  useRouteFocus()
  return null
}
```

---

### `useRoutePrefetch`

Source: [`src/hooks/useRoutePrefetch.ts`](../src/hooks/useRoutePrefetch.ts)

```ts
function useRoutePrefetch(preload: () => Promise<unknown>): {
  onMouseEnter: () => void
  onFocus: () => void
  onTouchStart: () => void
}
```

Returns event handlers that start `preload()` on hover, keyboard focus, or touch. A
successful preload runs once per hook instance; a rejection is logged and allows a later
event to retry. It does not return the preload promise.

```tsx
const prefetchHandlers = useRoutePrefetch(() => import('./Dashboard'))
return (
  <a href="/dashboard" {...prefetchHandlers}>
    Dashboard
  </a>
)
```

---

### `useSeo`

Source: [`src/hooks/useSeo.ts`](../src/hooks/useSeo.ts) · Uses
[`useDocumentTitle`](#usedocumenttitle)

```ts
function useSeo(options: UseSeoOptions): void

interface UseSeoOptions {
  title: string
  description?: string
  brandSuffix?: boolean // default: true
  restoreOnUnmount?: boolean // default: true
}
```

Sets the branded `document.title` and, when provided, the page's meta description. By
default, restores previous title and description values (or removes a description tag it
created) on unmount. DOM access is effect-only and SSR-guarded.

```tsx
function BondPage() {
  useSeo({ title: 'Bond', description: 'Manage your bonds.' })
  return <main>Bond details</main>
}
```

---

### `useReducedMotion`

Source: [`src/hooks/useReducedMotion.ts`](../src/hooks/useReducedMotion.ts) · See also: [motion-guidelines.md](motion-guidelines.md)

```ts
function useReducedMotion(): boolean
```

Returns `true` when the user has `prefers-reduced-motion: reduce` set, and stays in sync as
the OS preference changes. Gate or shorten animations on this value.

**Behavior notes**

- Subscribes to the `matchMedia` change event, with an `addListener`/`removeListener`
  fallback for legacy browsers; re-syncs once on mount in case the preference changed before
  subscribing.
- **SSR-safe / cleanup:** returns `false` when `window`/`matchMedia` is unavailable; removes
  its media-query listener on unmount.

```tsx
import { useReducedMotion } from '../hooks/useReducedMotion'

function Banner() {
  const reduceMotion = useReducedMotion()
  return <div className={reduceMotion ? 'no-anim' : 'slide-in'}>…</div>
}
```

---

### `useReducedTransparency`

Source: [`src/hooks/useReducedTransparency.ts`](../src/hooks/useReducedTransparency.ts) · See also: [ACCESSIBILITY.md](ACCESSIBILITY.md#6-reduced-transparency-behavior)

```ts
function useReducedTransparency(): boolean
```

Returns `true` when the user has `prefers-reduced-transparency: reduce` set, and stays in
sync as the OS preference changes. When `true`, any component that sets inline transparent
backgrounds (e.g. `rgba()` values) should fall back to a fully-opaque equivalent so that
content behind an overlay does not bleed through.

**Behavior notes**

- Identical subscription pattern to `useReducedMotion`: subscribes to `matchMedia`, with an
  `addListener`/`removeListener` fallback; re-syncs on mount.
- **CSS-first:** components that express backdrop colours via the `--credence-backdrop-light`,
  `--credence-backdrop-dark`, or `--credence-backdrop-mobile` tokens do **not** need this
  hook — the global `@media (prefers-reduced-transparency: reduce)` block in `src/index.css`
  overrides those tokens automatically. Reach for the hook only when transparency is applied
  via a JS inline style.
- **SSR-safe / cleanup:** returns `false` when `window`/`matchMedia` is unavailable; removes
  its media-query listener on unmount.

```tsx
import { useReducedTransparency } from '../hooks/useReducedTransparency'

function GlassPanel({ children }: { children: React.ReactNode }) {
  const reduceTransparency = useReducedTransparency()
  return (
    <div
      style={{
        background: reduceTransparency
          ? 'var(--credence-surface-card)'
          : 'rgba(255, 255, 255, 0.6)',
      }}
    >
      {children}
    </div>
  )
}
```

---

### `useScrollPreserver`

Source: [`src/hooks/useScrollPreserver.ts`](../src/hooks/useScrollPreserver.ts)

```ts
function useScrollPreserver(options: UseScrollPreserverOptions): void

interface UseScrollPreserverOptions {
  isActive: boolean
}
```

Preserves the page's scroll position and prevents content reflow when an overlay (drawer, modal, dialog) opens and locks body scroll. Without this hook, setting `overflow: hidden` on the body causes the scrollbar to disappear, which shifts the content horizontally by the scrollbar width — a jarring visual jump for users on long-scrolling pages.

**Behavior notes**

- **On activation** (`isActive → true`): saves the current `window.scrollY` and measures the scrollbar width (`window.innerWidth - document.documentElement.clientWidth`). Sets `overflow: hidden` on `document.body` to lock background scrolling, and adds `padding-right` equal to the scrollbar width to prevent horizontal reflow.
- **On deactivation** (`isActive → false` / unmount): restores the previous `overflow` and `padding-right` values, then calls `window.scrollTo(0, savedScrollY)` to return to the exact scroll position the user was at before the overlay opened.
- **No-op when inactive**: when `isActive` is `false`, the hook does nothing — no DOM mutations, no side effects.
- **Scrollbar‑width aware**: if the scrollbar width is zero (e.g. overlay scrollbars or a non-scrolling page), no padding is added. The saved `padding-right` is always restored exactly.
- **SSR-safe / cleanup:** all DOM work runs inside `useEffect`; the effect's cleanup function restores overflow, padding, and scroll position on unmount or when `isActive` flips to `false`.

```tsx
import { useState } from 'react'
import { useScrollPreserver } from '../hooks/useScrollPreserver'

function MyDrawer() {
  const [open, setOpen] = useState(false)

  useScrollPreserver({ isActive: open })

  return (
    <>
      <button onClick={() => setOpen(true)}>Open drawer</button>
      {open && <div className="drawer">{/* overlay content */}</div>}
    </>
  )
}
```

---

### `useScrollToTop`

Source: [`src/hooks/useScrollToTop.ts`](../src/hooks/useScrollToTop.ts)

```ts
function useScrollToTop(): boolean
```

Returns `true` when the page has been scrolled more than `BACK_TO_TOP_SCROLL_THRESHOLD` (800 px) from the top, and `false` otherwise. Used by [`BackToTop`](../src/components/BackToTop.tsx) to decide when to render the affordance.

**Exported constant:** `BACK_TO_TOP_SCROLL_THRESHOLD = 800` — the pixel threshold at which the button becomes visible.

**Cleanup:** removes the passive `scroll` listener on unmount.

```tsx
import { useScrollToTop } from '../hooks/useScrollToTop'

function MyComponent() {
  const showButton = useScrollToTop()
  return showButton ? <button>↑</button> : null
}
```

---

### `useTrustScore`

Source: [`src/hooks/useTrustScore.ts`](../src/hooks/useTrustScore.ts)

```ts
function useTrustScore(address: string): UseTrustScoreResult

interface UseTrustScoreResult {
  data: TrustScore | null
  isLoading: boolean
  error: ApiError | null
  refetch: () => void
}
```

Loads trust-score data for a Stellar public key from the Credence API
(`GET /trust-score/:address`).

**Behavior notes**

- **Manual / lazy:** does _not_ fetch on mount or on `address` change — call `refetch()`
  (e.g. after the user submits a lookup). Invalid/empty addresses (per
  [`isValidStellarAddress`](#stellar--address-validation)) are silently ignored.
- **Race-safe:** in-flight requests are aborted when `refetch` is called again or the hook
  unmounts; stale responses and `AbortError`s are discarded so only the latest result wins.
- **SSR-safe / cleanup:** no DOM/`window` access; the active `AbortController` is aborted on
  unmount.

```tsx
import { useState } from 'react'
import { useTrustScore } from '../hooks/useTrustScore'

function Lookup() {
  const [address, setAddress] = useState('')
  const { data, isLoading, error, refetch } = useTrustScore(address)

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        refetch()
      }}
    >
      <input value={address} onChange={(e) => setAddress(e.target.value)} />
      <button disabled={isLoading}>Look up</button>
      {error && <p role="alert">{error.message}</p>}
      {data && <p>Score: {data.score}</p>}
    </form>
  )
}
```

---

### `useWallet`

Source: [`src/hooks/useWallet.ts`](../src/hooks/useWallet.ts) · Built on [`freighterClient`](#freighterclient--wallet-sdk-wrapper)

```ts
function useWallet(settingsNetwork: string): UseWalletState

interface UseWalletState {
  address: string
  isConnected: boolean
  isConnecting: boolean
  error: WalletError | null
  connect: () => Promise<void>
  disconnect: () => void
  network: CredenceNetwork
}
```

Manages Freighter wallet connection state for the dApp. Pass the network selected in
`SettingsContext` (`'public'` or `'test'`; anything else is treated as `'public'`).

**Behavior notes**

- Wraps every Freighter call in browser guards and surfaces failures as a typed
  `WalletError` (`not_installed` | `rejected` | `network_mismatch` | `unknown`) instead of
  throwing.
- Attempts a **silent session restore** on mount (if access was previously granted) and
  watches for account changes via a Freighter watcher; a network mismatch between Freighter
  and Settings is reported as an error.
- **SSR-safe / cleanup:** `connect` and the restore effect early-return when `window` is
  undefined; the wallet-change watcher is stopped on `disconnect` and on unmount.

```tsx
import { useWallet } from '../hooks/useWallet'

function ConnectButton({ network }: { network: string }) {
  const { isConnected, isConnecting, address, connect, disconnect, error } = useWallet(network)

  if (isConnected) return <button onClick={disconnect}>{address.slice(0, 6)}… ✕</button>
  return (
    <>
      <button onClick={connect} disabled={isConnecting}>
        {isConnecting ? 'Connecting…' : 'Connect wallet'}
      </button>
      {error && <p role="alert">{error.message}</p>}
    </>
  )
}
```

---

### `useUsdcBalance`

Source: [`src/hooks/useUsdcBalance.ts`](../src/hooks/useUsdcBalance.ts) · Built on [`horizon`](#horizon--horizon-api-client)

```ts
function useUsdcBalance(): UseUsdcBalanceResult

type UseUsdcBalanceStatus = 'idle' | 'loading' | 'ready' | 'error'

interface UseUsdcBalanceResult {
  balance: number
  status: UseUsdcBalanceStatus
  error: Error | null
  refetch: () => void
}
```

Fetches the connected account's USDC balance from the Stellar Horizon API. Reads the
wallet address from `useWallet()` and the active network from `useSettings()`.

**Behavior notes**

- **Auto-fetches** on mount when a wallet is connected, and re-fetches whenever the
  connected address or active network changes.
- Returns `{ balance: 0, status: 'idle' }` when no wallet is connected — does not
  attempt a Horizon request.
- **Race-safe:** in-flight requests are aborted when `refetch` is called again, when
  address/network changes, or on unmount. Stale responses and `AbortError`s are discarded.
- Returns `0` balance when the account has no USDC trustline (asset not found on Horizon).
- **SSR-safe / cleanup:** no DOM access during render; the active `AbortController` is
  aborted on unmount.

```tsx
import { useUsdcBalance } from '../hooks/useUsdcBalance'
import { formatUsdc } from '@/lib/format'

function BalanceDisplay() {
  const { balance, status, error, refetch } = useUsdcBalance()

  if (status === 'idle') return <p>Connect wallet to see balance</p>
  if (status === 'loading') return <p>Loading balance…</p>
  if (status === 'error') {
    return (
      <p role="alert">
        Could not load balance. <button onClick={refetch}>Retry</button>
      </p>
    )
  }
  return <p>Available: {formatUsdc(balance)}</p>
}
```

---

### `useProductUpdates`

Source: [`src/hooks/useProductUpdates.ts`](../src/hooks/useProductUpdates.ts)

```ts
function useProductUpdates(): UseProductUpdatesResult

interface UseProductUpdatesResult {
  updates: readonly ProductUpdate[]
  unreadCount: number
  isLoading: boolean
  error: string | null
  markAllRead: () => void
  refetch: () => Promise<void>
}
```

- Sourced asynchronously from JSON feed (`CHANGELOG_FEED_URL` = `/changelog.json`) with fallback to static updates if offline or fetch fails.
- Persists read state in `localStorage` under `CHANGELOG_STORAGE_KEY` (`credence:last-seen-update-id`).
- Calculates `unreadCount` based on items newer than the stored last-seen update ID.

```tsx
import { useProductUpdates } from '../hooks/useProductUpdates'

function NotificationBadge() {
  const { unreadCount, markAllRead } = useProductUpdates()
  return (
    <button onClick={markAllRead}>Updates {unreadCount > 0 && <span>({unreadCount})</span>}</button>
  )
}
```

---

### `useSmartBack`

Source: [`src/hooks/useSmartBack.ts`](../src/hooks/useSmartBack.ts) · Pure utility: [`src/lib/smartBack.ts`](../src/lib/smartBack.ts)

```ts
function useSmartBack(options?: UseSmartBackOptions): UseSmartBackReturn

interface UseSmartBackOptions {
  fallback?: string // default: '/dashboard'
}

interface UseSmartBackReturn {
  goBack: () => void
  fallback: string
  getDestination: () => SmartBackResult
}
```

Smart back navigation hook that honours prior route state when navigating back and safely falls back to `/dashboard` (or a custom route) when history is missing.

**Behavior notes**

- **Prior route priority:** if `location.state.from` is present, `goBack()` navigates directly to that path.
- **History back:** if `from` state is absent and browser history is available (`window.history.length > 1`), calls `navigate(-1)`.
- **Missing history fallback:** if `from` state is absent and history is empty (e.g. direct deep link landing), navigates to `/dashboard`.

```tsx
import { useSmartBack } from '../hooks/useSmartBack'

function BackButton() {
  const { goBack } = useSmartBack({ fallback: '/dashboard' })

  return (
    <button onClick={goBack} aria-label="Go back">
      ← Back
    </button>
  )
}
```

---

### `useKeyboardShortcut`

Source: [`src/hooks/useKeyboardShortcut.ts`](../src/hooks/useKeyboardShortcut.ts)

```ts
function useKeyboardShortcut(
  keysOrConfig: ShortcutKeys | UseKeyboardShortcutConfig,
  callback?: ShortcutCallback,
  options?: UseKeyboardShortcutOptions
): void

type ShortcutKeys = string | string[] | (string | string[])[]

interface UseKeyboardShortcutOptions {
  enabled?: boolean // default: true
  preventDefault?: boolean // default: true
  stopPropagation?: boolean // default: false
  ignoreInputElements?: boolean // default: true
  target?: React.RefObject<HTMLElement | null> | Window | Document | null
  userAgent?: string
}
```

Platform-aware keyboard shortcut primitive that abstracts OS modifier differences (`Mod` / `Ctrl` vs `Cmd`, `Alt` vs `Option`) and enforces WCAG 2.1 AA accessibility guidelines by ignoring global keybindings when focused on editable form controls (`<input>`, `<textarea>`, `<select>`, `[contenteditable]`).

**Parameters & Options**

| Option                    | Required |        Default        | Description                                                                                                  |
| ------------------------- | :------: | :-------------------: | ------------------------------------------------------------------------------------------------------------ |
| `keys`                    |    ✓     |                       | Key combination(s) e.g. `['Mod', 'K']`, `['Alt', 'S']`, `'Ctrl+Shift+P'`, or `[['Mod', 'K'], ['Alt', 'K']]`. |
| `onShortcut` / `callback` |    ✓     |                       | Handler function invoked when a matching shortcut is pressed.                                                |
| `enabled`                 |          |        `true`         | Engage (`true`) / disengage (`false`) the event listener.                                                    |
| `preventDefault`          |          |        `true`         | Invokes `event.preventDefault()` when shortcut matches.                                                      |
| `stopPropagation`         |          |        `false`        | Invokes `event.stopPropagation()` when shortcut matches.                                                     |
| `ignoreInputElements`     |          |        `true`         | Excludes key events originating inside editable input controls for accessibility compliance.                 |
| `target`                  |          |       `window`        | Custom DOM element or ref to attach the listener to.                                                         |
| `userAgent`               |          | `navigator.userAgent` | User agent override for platform detection testing or SSR.                                                   |

**Behavior notes**

- **Platform key abstraction:** `Mod`, `CmdOrCtrl`, or `CtrlOrCmd` automatically maps to `Meta` (⌘) on macOS/iOS and `Ctrl` on Windows/Linux.
- **Alt/Option normalization:** `Option` and `Alt` tokens both match `event.altKey`.
- **WCAG compliance:** suppresses global shortcuts inside text inputs unless `ignoreInputElements: false` is explicitly set.
- **SSR-safe / cleanup:** event listeners attach inside `useEffect` and tear down automatically on unmount or deactivation.

```tsx
import { useKeyboardShortcut } from '../hooks/useKeyboardShortcut'

function CommandLauncher() {
  const [open, setOpen] = useState(false)

  // Opens launcher on Cmd+K (Mac) or Ctrl+K (Windows/Linux)
  useKeyboardShortcut(['Mod', 'K'], () => setOpen(true))

  return <LauncherModal open={open} onClose={() => setOpen(false)} />
}
```

---

## Utilities (`src/lib/`)

Framework-free helpers — pure functions and a wallet SDK wrapper. No React required.

### `format` — USDC formatting

Source: [`src/lib/format.ts`](../src/lib/format.ts) · Single source of truth for USDC display.

> **Canonical rule (closes #558):** Always use `formatUsdc(amount)` to display a USDC
> amount in the UI. Never inline `amount.toLocaleString('en-US') + ' USDC'`,
> `amount.toFixed(2) + ' USDC'`, or any other ad-hoc pattern. All monetary display
> helpers live in `format.ts` so every surface shows consistent numbers.

```ts
formatUsdc(amount: number): string        // 1234.5      → "1,234.5 USDC"
normalizeUSDC(rawValue: string): string   // "1,234.5"   → "1234.50"  (clamps <0 to "0.00"; invalid → "")
formatUSDC(rawValue: string): string      // "1234.5"    → "1,234.50" (invalid → unchanged)
formatUSDCDisplay(rawValue: string): string // alias of formatUSDC, for UI contexts
sanitizeUSDCInput(nextValue: string): string // "$1,000.50" → "1000.50" (≤2 decimals, strips junk)
```

**Behavior notes:** all helpers use the `en-US` locale for locale-independent separators;
empty input yields `""`; `normalizeUSDC` clamps negatives to `0` and rejects non-numeric
input, while `formatUSDC`/`formatUSDCDisplay` return the original text unchanged so the user
can correct it. SSR-safe (pure functions, no globals).

```ts
import { formatUsdc, sanitizeUSDCInput } from '@/lib/format'

// ✅ Correct — always use formatUsdc for display
formatUsdc(1000) // "1,000 USDC"
formatUsdc(1234.5) // "1,234.5 USDC"
formatUsdc(Number(str)) // when amount comes from a string state value

// ❌ Avoid — do not use ad-hoc patterns
// `${amount.toLocaleString('en-US')} USDC`
// `${amount.toFixed(2)} USDC`

sanitizeUSDCInput('12.345') // "12.34"
```

### `stellar` — address validation & middle truncation

Source: [`src/lib/stellar.ts`](../src/lib/stellar.ts) · Single source of truth for address handling.

```ts
isValidStellarAddress(address: string | undefined | null): boolean
truncateAddress(address: string | undefined | null): string
formatAddressForDisplay(address: string | undefined | null, mode: AddressDisplayMode | string | undefined): string
type AddressDisplayMode = 'full' | 'short' | 'friendly'
```

**Behavior notes:** validation requires exactly 56 uppercase-alphanumeric characters starting
with `G`.

`truncateAddress` performs **middle truncation**: for strings longer than 20 characters, it
preserves both the start (first 12 characters) and the end (last 8 characters), separated by
`...`. Strings ≤ 20 characters are returned unchanged. Whitespace is trimmed, and nullish/
empty input returns `""`.

`formatAddressForDisplay` renders an address in one of three modes:

- `'full'` — the complete address unchanged
- `'short'` — middle-truncated via `truncateAddress` (first 12 + `...` + last 8)
- `'friendly'` — a compact form (first 6 + `…` + last 4)

SSR-safe (pure functions, no DOM access).

```ts
import { isValidStellarAddress, truncateAddress, formatAddressForDisplay } from '@/lib/stellar'

isValidStellarAddress('GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA') // true
truncateAddress('GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA') // "GAAZI4TCR3TY...CCWNA"
formatAddressForDisplay('GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA', 'friendly') // "GAAZI4…CCWNA"
```

### `tier` — trust tiers

Source: [`src/lib/tier.ts`](../src/lib/tier.ts) · Aligned to [tier-thresholds.md](tier-thresholds.md).

```ts
type TrustTier = 'bronze' | 'silver' | 'gold' | 'platinum'
const TIER_THRESHOLDS // inclusive ranges; platinum.max === null (no cap)
tierForScore(score: number): TrustTier
```

**Behavior notes:** `tierForScore` maps a 0–1000 score to its tier, clamping negatives to
`bronze` and anything at/above 750 to `platinum`. `TIER_THRESHOLDS` is the single source of
truth for the numeric ranges. SSR-safe.

```ts
import { tierForScore } from '@/lib/tier'

tierForScore(300) // "silver"
tierForScore(900) // "platinum"
```

### `bondPenalty` — duration-based penalties

Source: [`src/lib/bondPenalty.ts`](../src/lib/bondPenalty.ts) · Rates mirror on-chain policy.

```ts
type BondDurationDays = 30 | 90 | 180
getPenaltyRateForDuration(durationDays: number): number // 30→0.2, 90→0.15, 180→0.1; unknown→0.2
computeBondSlashBreakdown(amountUsdc: number, durationDays: number): BondSlashBreakdown
```

**Behavior notes:** used in the **CreateBondFlow** review step to preview the cost of early
exit for a _prospective_ bond. Unknown durations fall back to the most conservative (highest)
rate. The breakdown returns both formatted strings and raw USDC numbers. SSR-safe.

```ts
import { computeBondSlashBreakdown } from '@/lib/bondPenalty'

computeBondSlashBreakdown(1000, 30)
// → { penaltyPercent: 20, penaltyAmount: '200 USDC', resultingBalance: '800 USDC', … }
```

### `penalty` — status-based penalties

Source: [`src/lib/penalty.ts`](../src/lib/penalty.ts)

```ts
type BondStatus = 'active' | 'locked' | 'grace-period'
interface MockBond { id: number; amountUsdc: number; status: BondStatus }
getPenaltyRate(status: BondStatus): number // locked→0.2, grace-period→0.1, active/other→0
computeWithdrawBreakdown(bond: MockBond): ConfirmDialogPenaltyBreakdown & { penaltyUsdc: number }
```

**Behavior notes:** the status-based counterpart to `bondPenalty` — computes the penalty for
an _existing_ bond from its lifecycle status, ready to feed the withdrawal `ConfirmDialog` on
Bond.tsx. SSR-safe.

```ts
import { computeWithdrawBreakdown } from '@/lib/penalty'

computeWithdrawBreakdown({ id: 1, amountUsdc: 1000, status: 'locked' })
// → { bondAmount: '1,000 USDC', penaltyPercent: 20, penaltyAmount: '200 USDC', resultingBalance: '800 USDC', penaltyUsdc: 200 }
```

### `freighterClient` — wallet SDK wrapper

Source: [`src/lib/freighterClient.ts`](../src/lib/freighterClient.ts) · Prefer [`useWallet`](#usewallet) in components.

```ts
const FREIGHTER_INSTALL_URL: string
type CredenceNetwork = 'public' | 'test'
mapFreighterNetwork(freighterNetwork: string): CredenceNetwork | null
checkFreighterInstalled(): Promise<boolean>
requestFreighterAccess(): Promise<{ ok: true; address: string } | { ok: false; code; message }>
fetchFreighterAddress(): Promise<string | null>   // silent, no prompt
fetchFreighterNetwork(): Promise<CredenceNetwork | null>
createWalletWatcher(onChange): Promise<{ stop: () => void } | null>
resetFreighterModuleCache(): void                  // tests only
```

**Behavior notes:** an SSR-safe, lazy-loading wrapper around `@stellar/freighter-api`.
Importing the module has no side effects; the SDK is imported on first use and cached.
Functions return `null`/failure results outside a browser instead of throwing.

- **Cleanup:** `createWalletWatcher` returns a `{ stop }` handle — **call `stop()`** to remove
  the subscription (e.g. on unmount). `useWallet` does this for you.

```ts
import { createWalletWatcher } from '@/lib/freighterClient'

const watcher = await createWalletWatcher(({ address }) => console.log('now:', address))
// later…
watcher?.stop()
```

### `horizon` — Horizon API client

Source: [`src/lib/horizon.ts`](../src/lib/horizon.ts) · Used by [`useUsdcBalance`](#useusdcbalance).

```ts
class HorizonError extends Error {
  readonly status: number
}

fetchUsdcBalance(
  address: string,
  network: CredenceNetwork,
  signal?: AbortSignal
): Promise<number>
```

**Behavior notes:** a lightweight, SSR-safe wrapper around the Stellar Horizon REST API.
Fetches the USDC balance for a given public key from the correct Horizon server
(`horizon.stellar.org` for public, `horizon-testnet.stellar.org` for test). Returns `0`
when the account has no USDC trustline or the account doesn't exist (404). Throws
`HorizonError` with the HTTP status on other failures. Accepts an optional `AbortSignal`
for cancellation.

```ts
import { fetchUsdcBalance, HorizonError } from '@/lib/horizon'

try {
  const balance = await fetchUsdcBalance('G…', 'public')
  console.log(`USDC balance: ${balance}`)
} catch (err) {
  if (err instanceof HorizonError) {
    console.error(`Horizon error ${err.status}: ${err.message}`)
  }
}
```

### `safeOpenExternal` — safe `window.open` wrapper

Source: [`src/lib/safeOpenExternal.ts`](../src/lib/safeOpenExternal.ts) · Defence-in-depth security utility.

```ts
type SafeOpenError =
  | { kind: 'blocked_protocol'; url: string; protocol: string }
  | { kind: 'invalid_url'; url: string }

type SafeOpenResult =
  | { ok: true; handle: WindowProxy | null }
  | { ok: false; error: SafeOpenError }

safeOpenExternal(url: string, features?: string): SafeOpenResult
```

**Threat model:** without this wrapper, passing a `javascript:` URI to `window.open`
executes arbitrary script in the opener's context, enabling credential theft or DOM
manipulation. Missing `noopener` on new windows also permits reverse tabnapping — the opened
tab holds a `window.opener` reference it can use to navigate the parent page.

**Behavior notes:**

- **Protocol allowlist** — only `https:`, `http:`, and `mailto:` are accepted. Any other
  scheme (`javascript:`, `data:`, `vbscript:`, `blob:`, etc.) is rejected with a typed error
  before `window.open` is called. Always opens target `_blank`.
- **Forced `noopener,noreferrer`** — injected into the feature string unconditionally, matching
  the `rel` attributes on every `<a target="_blank">` in the codebase. Duplicates are de-duped.
- **Never throws** — failures are returned as a typed discriminated union; callers do not need
  `try/catch`.
- Not SSR-safe (calls `window.open`); use only in browser event handlers.

```ts
import { safeOpenExternal } from '@/lib/safeOpenExternal'

const result = safeOpenExternal('https://stellar.expert/explorer/public/tx/abc123')
if (!result.ok) {
  console.error('Blocked:', result.error.kind, result.error.url)
}
```

---

## Adding a new primitive

When you add a hook to `src/hooks/` or a utility to `src/lib/`:

1. Write complete TSDoc on the export(s) — every parameter, the return, non-obvious
   behavior, and SSR-safety/cleanup expectations where the primitive touches
   `window`/`document`/`navigator`/`localStorage` or sets up subscriptions.
2. Add an entry here following the same shape (signature → params/return → behavior notes →
   usage example linking to source). Keep it accurate to the real signature — no aspirational
   APIs.
3. Add the entry to the [Contents](#contents) list above.
4. If the new primitive is a data-fetching hook, ensure it obeys the serialization contract
   described in [CONCURRENCY.md](CONCURRENCY.md).
