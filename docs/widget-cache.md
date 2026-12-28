# Widget data and per-widget refresh

> The standalone `WidgetCache` store (`src/widgetCache/`, `useWidgetCache`,
> `<WidgetCacheProvider>`, `src/config/widgetCache.ts`) was retired in #1625.
> Dashboard widgets and pages now share one cache: `useApiQuery`.

## One cache for every page

`src/hooks/useApiQuery.ts` keeps a module-level cache keyed by API path plus
an optional identity scope (for example the selected network). Because every
data hook goes through it, opening the Dashboard, moving to Trust Score for
the same address and coming back makes **one** request within the stale time.

| Hook                       | Endpoint                            | Fetches                                 |
| -------------------------- | ----------------------------------- | --------------------------------------- |
| `useTrustScore(address)`   | `GET /trust-score/:address`         | on `refetch()` (lookup)                 |
| `useActivity(address)`     | `GET /activity/:address`            | on `refetch()` (lookup)                 |
| `useTrustHistory(address)` | `GET /trust-score/:address/history` | automatically when the address is valid |
| `useBond(address)`         | `GET /bonds/:address`               | automatically                           |

Lookup hooks are built on `useApiLookup` (`src/hooks/useApiLookup.ts`): the
first `refetch()` for a target reads the cache, and a second `refetch()` for
the same target forces a new request.

### Cache behaviour

- **Stale-while-revalidate**: fresh data (younger than `staleTimeMs`) is
  served with no request; stale data within `ttlMs` is shown while a refresh
  runs in the background.
- **Bounded**: the cache is an LRU capped at `QUERY_CACHE_TTLS.MAX_ENTRIES`
  (default 200, override with `VITE_QUERY_CACHE_MAX_ENTRIES`). A fresh hit
  marks an entry as recently used.
- **Aborts**: a superseded or unmounted request is aborted, and an abort is
  never shown as an error.
- **PII scrubbing**: responses pass through `scrubPII` before they are cached
  or returned (`src/lib/piiScrub.ts`).
- **Validation and shaping**: `validate` is passed to `apiFetch`; `transform`
  shapes the scrubbed response before it is cached (throwing surfaces an
  error and caches nothing); `mapError` turns unexpected failures into an
  `ApiError`.
- **Wallet teardown** clears the cache with `clearApiQueryCache()`.

## Per-widget refresh

`<WidgetRefreshButton>` (`src/components/widget/`) is presentational. Wire it
to the widget's own query so a refresh only refetches that widget:

```tsx
const trust = useTrustScore(address)

<WidgetRefreshButton
  onRefresh={trust.refetch}
  isLoading={trust.isLoading}
  label="trust score"
/>
```

No provider is needed: the cache lives at module level, so it survives
route-level error boundaries, settings reloads and wallet reconnects.
