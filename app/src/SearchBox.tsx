import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { perfSearchRender } from './perf';
import type { SearchClient, SearchResult, SearchStatus } from './search/client';

type Props = { client: SearchClient; onSelect: (result: SearchResult) => void };
type QueryResponse = { q: string; results: SearchResult[]; failed?: boolean };

function statusText(status: SearchStatus, response: QueryResponse | null) {
  if (status.core === 'error') return 'Search could not load.';
  if (status.core === 'loading') return 'Loading landmarks and streets…';
  if (status.lazy === 'loading') return 'Loading more places…';
  if (status.lazy === 'error') return 'More places could not load.';
  if (response?.failed) return 'Search failed. Try again.';
  if (response?.results.length === 0) return 'No matching places.';
  return '';
}

export function SearchBox({ client, onSelect }: Props) {
  const id = useId();
  const listId = `${id}-results`;
  const statusId = `${id}-status`;
  const lazyStarted = useRef(false);
  const activeOption = useRef<HTMLLIElement>(null);
  const [status, setStatus] = useState<SearchStatus>({ core: 'loading', lazy: 'idle' });
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [activeId, setActiveId] = useState<string>();
  const [response, setResponse] = useState<QueryResponse | null>(null);

  const q = value.trim();
  const currentResponse = open && !composing && response?.q === q ? response : null;
  const results = currentResponse?.results;
  const expanded = Boolean(results?.length);
  const activeIndex = results?.findIndex(result => result.id === activeId) ?? -1;
  const statusMessage = statusText(status, currentResponse);
  const lazyReady = status.lazy === 'ready';

  useEffect(() => client.onStatus(setStatus), [client]);

  useEffect(() => {
    if (!open || !q || composing || status.core !== 'ready') return;
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      void client.query(q, 8)
        .then(result => {
          if (!cancelled) setResponse(result);
        })
        .catch(() => {
          if (!cancelled) setResponse({ q, results: [], failed: true });
        });
    }, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [client, composing, lazyReady, open, q, status.core]);

  useEffect(() => {
    if (currentResponse) perfSearchRender(currentResponse.q, currentResponse.results.length);
  }, [currentResponse]);

  useEffect(() => {
    activeOption.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  function close() {
    setOpen(false);
    setActiveId(undefined);
  }

  function select(result: SearchResult) {
    setValue(result.name);
    setResponse(null);
    close();
    onSelect(result);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === 'Enter' && results && activeIndex >= 0) {
      event.preventDefault();
      select(results[activeIndex]);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (!q) return;
    event.preventDefault();
    setOpen(true);
    if (!results?.length) return;
    const lastIndex = results.length - 1;
    const nextIndex = event.key === 'ArrowDown'
      ? (activeIndex === lastIndex ? 0 : activeIndex + 1)
      : (activeIndex <= 0 ? lastIndex : activeIndex - 1);
    setActiveId(results[nextIndex].id);
  }

  return (
    <div className="search">
      <label htmlFor={id}>Find a place in Thai or English</label>
      <input
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        placeholder="Wat Arun, ถนนข้าวสาร"
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={expanded}
        aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        aria-describedby={statusMessage ? statusId : undefined}
        value={value}
        onFocus={() => {
          if (!lazyStarted.current) {
            lazyStarted.current = true;
            client.loadLazy();
          }
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
        onBlur={close}
        onChange={event => {
          setValue(event.target.value);
          setActiveId(undefined);
          setOpen(true);
        }}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onKeyDown={onKeyDown}
      />
      <div id={statusId} className="search-status" role="status">{statusMessage}</div>
      <ul id={listId} className="results" role="listbox" aria-label="Places" hidden={!expanded}>
        {results?.map((result, index) => (
          <li
            key={result.id}
            id={`${listId}-${index}`}
            ref={index === activeIndex ? activeOption : undefined}
            role="option"
            aria-selected={index === activeIndex}
            onMouseDown={event => event.preventDefault()}
            onClick={() => select(result)}
          >
            <bdi className="result-name">{result.name}</bdi>
            {result.altName && <bdi className="result-alt">{result.altName}</bdi>}
            <span className="result-kind">{result.kindLabel}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
