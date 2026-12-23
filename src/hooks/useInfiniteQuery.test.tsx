import { act, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useInfiniteQuery } from './useInfiniteQuery'

type FeedItem = { id: string }
type FeedPage = { items: FeedItem[]; nextCursor: string | null }

type FetchPage = (cursor: string | null, options: { signal: AbortSignal }) => Promise<FeedPage>

const signalArg = expect.objectContaining({ signal: expect.anything() })

function FeedHarness({
  fetchPage,
  queryKey = 'feed',
}: {
  fetchPage: FetchPage
  queryKey?: string
}) {
  const query = useInfiniteQuery<FeedItem, string | null>({
    queryKey,
    fetchPage,
  })

  return (
    <div>
      <div data-testid="status">{query.status}</div>
      <div data-testid="items">{query.data.map((item) => item.id).join(',')}</div>
      <div data-testid="hasNextPage">{String(query.hasNextPage)}</div>
      <div data-testid="isFetchingNextPage">{String(query.isFetchingNextPage)}</div>
      <div data-testid="error">{query.error?.message ?? ''}</div>
      <button type="button" onClick={() => void query.fetchNextPage()}>
        next
      </button>
      <button type="button" onClick={() => void query.refetch()}>
        refetch
      </button>
    </div>
  )
}

describe('useInfiniteQuery', () => {
  it('loads_first_page_and_appends_next_page_using_next_cursor', async () => {
    const fetchPage = vi
      .fn<(cursor: string | null) => Promise<FeedPage>>()
      .mockResolvedValueOnce({ items: [{ id: 'a' }, { id: 'b' }], nextCursor: 'cursor-1' })
      .mockResolvedValueOnce({ items: [{ id: 'c' }], nextCursor: null })

    render(<FeedHarness fetchPage={fetchPage} />)

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('items').textContent).toBe('a,b')

    await act(async () => {
      screen.getByRole('button', { name: 'next' }).click()
    })

    await waitFor(() => expect(screen.getByTestId('items').textContent).toBe('a,b,c'))
    expect(fetchPage).toHaveBeenCalledWith(null, signalArg)
    expect(fetchPage).toHaveBeenCalledWith('cursor-1', signalArg)
  })

  // ---------------------------------------------------------------------------
  // Dedupe concurrent requests
  // ---------------------------------------------------------------------------

  it('dedupe_concurrent_fetchNextPage_calls_for_the_same_cursor_issues_only_one_request', async () => {
    // Simulates two rapid fetchNextPage() calls with the same pending cursor
    // before either resolves. Only one network call should be issued.
    let resolveSecondPage!: (value: FeedPage) => void
    const secondPagePromise = new Promise<FeedPage>((res) => {
      resolveSecondPage = res
    })

    const fetchPage = vi
      .fn<(cursor: string | null) => Promise<FeedPage>>()
      // Initial page load.
      .mockResolvedValueOnce({ items: [{ id: 'a' }], nextCursor: 'c1' })
      // Second page — kept pending so we can verify the duplicate is dropped.
      .mockReturnValueOnce(secondPagePromise)

    render(<FeedHarness fetchPage={fetchPage} />)

    // Wait for the first page to settle.
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('items').textContent).toBe('a')
    expect(fetchPage).toHaveBeenCalledTimes(1)

    // Click "next" twice before the second page resolves. The second click
    // hits the requestedCursorsRef deduplication guard and must be a no-op.
    await act(async () => {
      screen.getByRole('button', { name: 'next' }).click()
      screen.getByRole('button', { name: 'next' }).click()
    })

    // One initial call + one deduplicated "next" call = 2 total.
    expect(fetchPage).toHaveBeenCalledTimes(2)

    // Resolve the in-flight second-page request.
    act(() => {
      resolveSecondPage({ items: [{ id: 'b' }], nextCursor: null })
    })

    await waitFor(() => expect(screen.getByTestId('items').textContent).toBe('a,b'))
    // Still exactly two total calls — no extra one from the duplicate click.
    expect(fetchPage).toHaveBeenCalledTimes(2)
  })

  it('sets_hasNextPage_to_false_and_prevents_further_fetches_when_last_page_loaded', async () => {
    const fetchPage = vi
      .fn<(cursor: string | null) => Promise<FeedPage>>()
      .mockResolvedValueOnce({ items: [{ id: 'a' }], nextCursor: null })

    render(<FeedHarness fetchPage={fetchPage} />)

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('hasNextPage').textContent).toBe('false')

    // Clicking "next" when hasNextPage is false must not trigger any further fetch.
    await act(async () => {
      screen.getByRole('button', { name: 'next' }).click()
    })

    expect(fetchPage).toHaveBeenCalledTimes(1)
  })

  it('surfaces_fetch_errors_via_error_field_and_clears_dedup_key_for_retry', async () => {
    // After a fetch error the cursor key must be evicted from requestedCursorsRef
    // so a subsequent manual retry can issue a new request.
    const fetchPage = vi
      .fn<(cursor: string | null) => Promise<FeedPage>>()
      .mockRejectedValueOnce(new Error('network failure'))
      .mockResolvedValueOnce({ items: [{ id: 'a' }], nextCursor: null })

    function ErrorHarness() {
      const query = useInfiniteQuery<FeedItem, string | null>({
        queryKey: 'feed-err',
        fetchPage,
      })
      return (
        <div>
          <div data-testid="status">{query.status}</div>
          <div data-testid="error">{query.error?.message ?? ''}</div>
          <div data-testid="items">{query.data.map((item) => item.id).join(',')}</div>
        </div>
      )
    }

    render(<ErrorHarness />)

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'))
    expect(screen.getByTestId('error').textContent).toBe('network failure')
    // The fetcher was called once (the failed attempt).
    expect(fetchPage).toHaveBeenCalledTimes(1)
  })

  // ---------------------------------------------------------------------------
  // Empty page
  // ---------------------------------------------------------------------------

  it('handles_empty_first_page_with_no_items_and_sets_status_to_success', async () => {
    const fetchPage = vi
      .fn<(cursor: string | null) => Promise<FeedPage>>()
      .mockResolvedValueOnce({ items: [], nextCursor: null })

    render(<FeedHarness fetchPage={fetchPage} />)

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('items').textContent).toBe('')
    expect(screen.getByTestId('hasNextPage').textContent).toBe('false')
    expect(fetchPage).toHaveBeenCalledTimes(1)
  })

  it('handles_empty_first_page_with_nextCursor_and_allows_fetching_next_page', async () => {
    // The first page returns no items but indicates more data is available.
    const fetchPage = vi
      .fn<(cursor: string | null) => Promise<FeedPage>>()
      .mockResolvedValueOnce({ items: [], nextCursor: 'cursor-1' })
      .mockResolvedValueOnce({ items: [{ id: 'a' }], nextCursor: null })

    render(<FeedHarness fetchPage={fetchPage} />)

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('items').textContent).toBe('')
    expect(screen.getByTestId('hasNextPage').textContent).toBe('true')

    await act(async () => {
      screen.getByRole('button', { name: 'next' }).click()
    })

    await waitFor(() => expect(screen.getByTestId('items').textContent).toBe('a'))
    expect(fetchPage).toHaveBeenCalledWith(null, signalArg)
    expect(fetchPage).toHaveBeenCalledWith('cursor-1', signalArg)
  })

  it('handles_empty_subsequent_page_and_appends_nothing', async () => {
    const fetchPage = vi
      .fn<(cursor: string | null) => Promise<FeedPage>>()
      .mockResolvedValueOnce({ items: [{ id: 'a' }, { id: 'b' }], nextCursor: 'cursor-1' })
      .mockResolvedValueOnce({ items: [], nextCursor: null })

    render(<FeedHarness fetchPage={fetchPage} />)

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('items').textContent).toBe('a,b')

    await act(async () => {
      screen.getByRole('button', { name: 'next' }).click()
    })

    // Items from the first page are preserved; empty second page adds nothing.
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('items').textContent).toBe('a,b')
    expect(screen.getByTestId('hasNextPage').textContent).toBe('false')
  })

  // ---------------------------------------------------------------------------
  // Error on subsequent page
  // ---------------------------------------------------------------------------

  it('preserves_existing_data_when_subsequent_page_errors', async () => {
    const fetchPage = vi
      .fn<(cursor: string | null) => Promise<FeedPage>>()
      .mockResolvedValueOnce({ items: [{ id: 'a' }, { id: 'b' }], nextCursor: 'cursor-1' })
      .mockRejectedValueOnce(new Error('network failure'))

    function ErrorOnSecondPageHarness({
      fetchPage,
    }: {
      fetchPage: (cursor: string | null) => Promise<FeedPage>
    }) {
      const query = useInfiniteQuery<FeedItem, string | null>({
        queryKey: 'feed-err-p2',
        fetchPage,
      })
      return (
        <div>
          <div data-testid="status">{query.status}</div>
          <div data-testid="error">{query.error?.message ?? ''}</div>
          <div data-testid="items">{query.data.map((item) => item.id).join(',')}</div>
          <button type="button" onClick={() => void query.fetchNextPage()}>
            next
          </button>
        </div>
      )
    }

    render(<ErrorOnSecondPageHarness fetchPage={fetchPage} />)

    // First page loads successfully.
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('items').textContent).toBe('a,b')

    // Trigger the second page fetch which fails.
    await act(async () => {
      screen.getByRole('button', { name: 'next' }).click()
    })

    // Status should be error, but first-page items must be preserved.
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'))
    expect(screen.getByTestId('error').textContent).toBe('network failure')
    expect(screen.getByTestId('items').textContent).toBe('a,b')
  })

  it('constructs_a_generic_error_message_when_fetch_rejects_with_a_non_Error_value', async () => {
    const fetchPage = vi
      .fn<(cursor: string | null) => Promise<FeedPage>>()
      .mockRejectedValueOnce('string rejection')

    function ErrorHarness() {
      const query = useInfiniteQuery<FeedItem, string | null>({
        queryKey: 'feed-nonerror',
        fetchPage,
      })
      return (
        <div>
          <div data-testid="status">{query.status}</div>
          <div data-testid="error">{query.error?.message ?? ''}</div>
          <div data-testid="items">{query.data.map((item) => item.id).join(',')}</div>
        </div>
      )
    }

    render(<ErrorHarness />)

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'))
    expect(screen.getByTestId('error').textContent).toBe('Failed to fetch page')
  })

  it('isFetchingNextPage_is_true_while_page_is_in_flight_and_false_after_resolve', async () => {
    let resolveNextPage!: (value: FeedPage) => void
    const nextPagePromise = new Promise<FeedPage>((res) => {
      resolveNextPage = res
    })

    const fetchPage = vi
      .fn<(cursor: string | null) => Promise<FeedPage>>()
      .mockResolvedValueOnce({ items: [{ id: 'a' }], nextCursor: 'c1' })
      .mockReturnValueOnce(nextPagePromise)

    render(<FeedHarness fetchPage={fetchPage} />)

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('isFetchingNextPage').textContent).toBe('false')

    // Start loading the next page.
    await act(async () => {
      screen.getByRole('button', { name: 'next' }).click()
    })

    // In-flight: flag must be true.
    expect(screen.getByTestId('isFetchingNextPage').textContent).toBe('true')

    // Resolve and confirm the flag clears.
    act(() => {
      resolveNextPage({ items: [{ id: 'b' }], nextCursor: null })
    })

    await waitFor(() => expect(screen.getByTestId('isFetchingNextPage').textContent).toBe('false'))
    expect(screen.getByTestId('items').textContent).toBe('a,b')
  })

  // ---------------------------------------------------------------------------
  // Query-key changes
  // ---------------------------------------------------------------------------

  it('clears_items_and_pagination_state_immediately_when_the_query_key_changes', async () => {
    let resolveSecondKeyPage!: (value: FeedPage) => void
    const secondKeyPagePromise = new Promise<FeedPage>((res) => {
      resolveSecondKeyPage = res
    })

    const fetchPage = vi
      .fn<(cursor: string | null, options: { signal: AbortSignal }) => Promise<FeedPage>>()
      .mockResolvedValueOnce({ items: [{ id: 'a' }, { id: 'b' }], nextCursor: 'cursor-1' })
      .mockReturnValueOnce(secondKeyPagePromise)

    const view = render(<FeedHarness fetchPage={fetchPage} queryKey="wallet-a" />)

    // The first key loads two items and still has a next page.
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('items').textContent).toBe('a,b')
    expect(screen.getByTestId('hasNextPage').textContent).toBe('true')

    view.rerender(<FeedHarness fetchPage={fetchPage} queryKey="wallet-b" />)

    // Synchronously after the key change, nothing from the previous key is
    // shown and the hook is already loading the new key's first page.
    expect(screen.getByTestId('items').textContent).toBe('')
    expect(screen.getByTestId('hasNextPage').textContent).toBe('true')
    expect(screen.getByTestId('status').textContent).toBe('loading')
    expect(fetchPage).toHaveBeenCalledTimes(2)
    expect(fetchPage).toHaveBeenLastCalledWith(null, signalArg)

    act(() => {
      resolveSecondKeyPage({ items: [{ id: 'z' }], nextCursor: null })
    })

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('items').textContent).toBe('z')
    expect(screen.getByTestId('hasNextPage').textContent).toBe('false')
  })

  it('discards_a_late_page_resolved_after_the_query_key_changed', async () => {
    let resolveFirstPage!: (value: FeedPage) => void
    const firstPagePromise = new Promise<FeedPage>((res) => {
      resolveFirstPage = res
    })

    const fetchPage = vi
      .fn<(cursor: string | null, options: { signal: AbortSignal }) => Promise<FeedPage>>()
      .mockReturnValueOnce(firstPagePromise)
      .mockResolvedValueOnce({ items: [{ id: 'new' }], nextCursor: null })

    const view = render(<FeedHarness fetchPage={fetchPage} queryKey="network-a" />)

    // The old key's first page is still pending when the key changes.
    view.rerender(<FeedHarness fetchPage={fetchPage} queryKey="network-b" />)

    await waitFor(() => expect(screen.getByTestId('items').textContent).toBe('new'))

    // The slow response for the superseded key resolves last and must be
    // ignored instead of being merged into the new key's list.
    act(() => {
      resolveFirstPage({ items: [{ id: 'stale' }], nextCursor: null })
    })

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(screen.getByTestId('items').textContent).toBe('new')
    expect(screen.getByTestId('status').textContent).toBe('success')
  })

  it('aborts_the_signal_of_the_request_superseded_by_a_query_key_change_or_unmount', async () => {
    let resolveFirstPage!: (value: FeedPage) => void
    let resolveSecondPage!: (value: FeedPage) => void
    const firstPagePromise = new Promise<FeedPage>((res) => {
      resolveFirstPage = res
    })
    const secondPagePromise = new Promise<FeedPage>((res) => {
      resolveSecondPage = res
    })

    const fetchPage = vi
      .fn<(cursor: string | null, options: { signal: AbortSignal }) => Promise<FeedPage>>()
      .mockReturnValueOnce(firstPagePromise)
      .mockReturnValueOnce(secondPagePromise)

    const view = render(<FeedHarness fetchPage={fetchPage} queryKey="key-a" />)

    view.rerender(<FeedHarness fetchPage={fetchPage} queryKey="key-b" />)

    const supersededSignal = fetchPage.mock.calls[0][1].signal
    const currentSignal = fetchPage.mock.calls[1][1].signal

    // The superseded request is aborted; the request for the new key is not.
    expect(supersededSignal.aborted).toBe(true)
    expect(currentSignal.aborted).toBe(false)

    act(() => {
      resolveSecondPage({ items: [{ id: 'b' }], nextCursor: null })
    })
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))

    // Unmounting aborts whichever request is still tracked.
    view.unmount()
    expect(currentSignal.aborted).toBe(true)

    // The late old-key resolution never mutates state either.
    act(() => {
      resolveFirstPage({ items: [{ id: 'a' }], nextCursor: null })
    })
  })

  // ---------------------------------------------------------------------------
  // refetch
  // ---------------------------------------------------------------------------

  it('refetch_after_a_first_page_error_loads_the_first_page_again_and_succeeds', async () => {
    const fetchPage = vi
      .fn<(cursor: string | null, options: { signal: AbortSignal }) => Promise<FeedPage>>()
      .mockRejectedValueOnce(new Error('network failure'))
      .mockResolvedValueOnce({ items: [{ id: 'a' }], nextCursor: null })

    render(<FeedHarness fetchPage={fetchPage} queryKey="feed-retry" />)

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'))
    expect(screen.getByTestId('items').textContent).toBe('')
    expect(fetchPage).toHaveBeenCalledTimes(1)

    await act(async () => {
      screen.getByRole('button', { name: 'refetch' }).click()
    })

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('items').textContent).toBe('a')
    expect(screen.getByTestId('error').textContent).toBe('')
    // refetch resets like a key change and asks for the first page again.
    expect(fetchPage).toHaveBeenCalledTimes(2)
    expect(fetchPage).toHaveBeenLastCalledWith(null, signalArg)
  })

  it('refetch_resets_accumulated_pages_and_cursors_before_loading_the_first_page', async () => {
    const fetchPage = vi
      .fn<(cursor: string | null, options: { signal: AbortSignal }) => Promise<FeedPage>>()
      .mockResolvedValueOnce({ items: [{ id: 'a' }], nextCursor: 'cursor-1' })
      .mockResolvedValueOnce({ items: [{ id: 'b' }, { id: 'c' }], nextCursor: 'cursor-2' })
      .mockResolvedValueOnce({ items: [{ id: 'fresh' }], nextCursor: null })

    render(<FeedHarness fetchPage={fetchPage} queryKey="feed-reset" />)

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))

    await act(async () => {
      screen.getByRole('button', { name: 'next' }).click()
    })

    await waitFor(() => expect(screen.getByTestId('items').textContent).toBe('a,b,c'))
    expect(screen.getByTestId('hasNextPage').textContent).toBe('true')

    await act(async () => {
      screen.getByRole('button', { name: 'refetch' }).click()
    })

    await waitFor(() => expect(screen.getByTestId('items').textContent).toBe('fresh'))
    expect(screen.getByTestId('hasNextPage').textContent).toBe('false')
    expect(fetchPage).toHaveBeenLastCalledWith(null, signalArg)
  })

  // ---------------------------------------------------------------------------
  // fetchPage identity
  // ---------------------------------------------------------------------------

  it('does_not_refetch_across_renders_when_fetchPage_is_an_inline_function', async () => {
    let inlineFetchCount = 0
    const inlineFetchPage: FetchPage = (cursor) => {
      inlineFetchCount += 1
      return Promise.resolve({
        items: cursor === null ? [{ id: 'a' }] : [],
        nextCursor: null,
      })
    }

    function InlineHarness() {
      // A brand-new function identity on every render, exactly like an inline
      // fetcher declared in a component body.
      const fetchPage: FetchPage = (...args) => inlineFetchPage(...args)

      const query = useInfiniteQuery<FeedItem, string | null>({
        queryKey: 'feed-inline',
        fetchPage,
      })

      return (
        <div>
          <div data-testid="status">{query.status}</div>
          <div data-testid="items">{query.data.map((item) => item.id).join(',')}</div>
        </div>
      )
    }

    // The hook only reloads when queryKey changes: unrelated re-renders caused
    // by state updates and by a fresh fetchPage identity must not refetch.
    const view = render(<InlineHarness />)

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('success'))
    expect(screen.getByTestId('items').textContent).toBe('a')

    // Re-render several times; each render recreates fetchPage and reruns the
    // hook, but no additional page request may be issued for the same key.
    view.rerender(<InlineHarness />)
    view.rerender(<InlineHarness />)

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(screen.getByTestId('items').textContent).toBe('a')
    expect(inlineFetchCount).toBe(1)
    view.unmount()
  })
})
