import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { initSelectionController } from '../content/selection-controller';
import type { RuntimeMessage } from '../shared/messages';
import { getPdfFilenameFromUrl, parsePdfViewerUrl } from '../shared/pdf';
import { getSystemPrefersDark, normalizeThemeMode, resolveTheme } from '../shared/theme';
import type { ThemeMode } from '../shared/types';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

const MIN_SCALE = 0.5;
const MAX_SCALE = 3.0;
const SCALE_STEP = 0.2;

interface SearchMatch {
  pageNumber: number;
  occurrenceIndex: number;
}

interface PageSlotProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  defaultWidth: number;
  defaultHeight: number;
  searchQuery: string;
  activeMatchOnPage: number | null;
  registerPageRef: (pageNumber: number, el: HTMLDivElement | null) => void;
  onBecomeVisible: (pageNumber: number) => void;
}

function PageSlot({
  pdfDoc,
  pageNumber,
  scale,
  defaultWidth,
  defaultHeight,
  searchQuery,
  activeMatchOnPage,
  registerPageRef,
  onBecomeVisible,
}: PageSlotProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [isNearViewport, setIsNearViewport] = useState(pageNumber <= 2);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: Math.round(defaultWidth * scale),
    height: Math.round(defaultHeight * scale),
  });
  const [renderTick, setRenderTick] = useState(0);

  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      containerRef.current = el;
      registerPageRef(pageNumber, el);
    },
    [pageNumber, registerPageRef],
  );

  useEffect(() => {
    setDimensions({
      width: Math.round(defaultWidth * scale),
      height: Math.round(defaultHeight * scale),
    });
  }, [defaultWidth, defaultHeight, scale]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsNearViewport(true);
            if (entry.intersectionRatio >= 0.35) {
              onBecomeVisible(pageNumber);
            }
          } else {
            const selection = window.getSelection();
            const hasSelectionInside =
              selection &&
              !selection.isCollapsed &&
              selection.anchorNode &&
              el.contains(selection.anchorNode);
            if (!hasSelectionInside) {
              setIsNearViewport(false);
            }
          }
        }
      },
      { rootMargin: '600px 0px', threshold: [0, 0.35] },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [pageNumber, onBecomeVisible]);

  useEffect(() => {
    if (!isNearViewport) {
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (textLayerRef.current) {
        textLayerRef.current.innerHTML = '';
      }
      return;
    }

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let textLayerInstance: { cancel: () => void; render: () => Promise<void> } | null = null;

    void (async () => {
      try {
        const page: PDFPageProxy = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const cssWidth = Math.round(viewport.width);
        const cssHeight = Math.round(viewport.height);
        setDimensions({ width: cssWidth, height: cssHeight });

        const canvas = canvasRef.current;
        const textLayerDiv = textLayerRef.current;
        if (!canvas || !textLayerDiv) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
        renderTask = page.render({
          canvasContext: ctx,
          viewport,
          transform,
        });
        await renderTask.promise;
        if (cancelled) return;

        textLayerDiv.innerHTML = '';
        textLayerDiv.style.width = `${cssWidth}px`;
        textLayerDiv.style.height = `${cssHeight}px`;
        textLayerDiv.style.setProperty('--scale-factor', String(scale));

        const textContent = await page.getTextContent();
        if (cancelled) return;

        textLayerInstance = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container: textLayerDiv,
          viewport,
        });
        await textLayerInstance.render();
        if (!cancelled) {
          setRenderTick((t) => t + 1);
        }
      } catch {
        // Render cancelled or page disposed.
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayerInstance?.cancel();
    };
  }, [pdfDoc, pageNumber, scale, isNearViewport]);

  // Highlight search matches inside the rendered text layer.
  useEffect(() => {
    const textLayerDiv = textLayerRef.current;
    if (!textLayerDiv) return;
    const spans = Array.from(textLayerDiv.querySelectorAll('span'));
    const q = searchQuery.trim().toLowerCase();
    let hitCount = 0;

    for (const span of spans) {
      span.classList.remove('ra-pdf-search-hit', 'ra-pdf-search-hit-active');
      if (!q) continue;
      const text = (span.textContent ?? '').toLowerCase();
      if (text.includes(q)) {
        span.classList.add('ra-pdf-search-hit');
        if (activeMatchOnPage !== null && hitCount === activeMatchOnPage) {
          span.classList.add('ra-pdf-search-hit-active');
          span.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
        hitCount += 1;
      }
    }
  }, [searchQuery, activeMatchOnPage, renderTick]);

  return (
    <div
      ref={setRefs}
      data-ra-pdf-page={pageNumber}
      className="ra-pdf-page"
      style={{ width: `${dimensions.width}px`, height: `${dimensions.height}px` }}
    >
      <canvas ref={canvasRef} />
      <div ref={textLayerRef} className="textLayer" />
    </div>
  );
}

export function PdfViewerApp() {
  const originalUrl = useMemo(() => parsePdfViewerUrl(window.location.href), []);
  const fallbackFilename = useMemo(
    () => (originalUrl ? getPdfFilenameFromUrl(originalUrl) : 'PDF Viewer'),
    [originalUrl],
  );

  const [themeMode, setThemeMode] = useState<ThemeMode>('system');
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfTitle, setPdfTitle] = useState<string>(fallbackFilename);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [scale, setScale] = useState(1.25);
  const [basePageSize, setBasePageSize] = useState<{ width: number; height: number }>({
    width: 612,
    height: 792,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isScannedNotice, setIsScannedNotice] = useState(false);
  const [passwordState, setPasswordState] = useState<{
    open: boolean;
    incorrect: boolean;
    resolver: ((password: string) => void) | null;
  }>({ open: false, incorrect: false, resolver: null });
  const [passwordInput, setPasswordInput] = useState('');

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [activeSearchIdx, setActiveSearchIdx] = useState(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const pageTextCacheRef = useRef<Map<number, string>>(new Map());
  const cachedWindowIdRef = useRef<number | undefined>(undefined);
  const pdfTitleRef = useRef<string>(pdfTitle);
  pdfTitleRef.current = pdfTitle;

  const registerPageRef = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) {
      pageRefs.current.set(pageNumber, el);
    } else {
      pageRefs.current.delete(pageNumber);
    }
  }, []);

  // Sync theme with Reading Assistant settings.
  useEffect(() => {
    const apply = (mode: ThemeMode) => {
      const resolved = resolveTheme(mode, getSystemPrefersDark());
      document.documentElement.setAttribute('data-theme', resolved);
    };

    apply(themeMode);

    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      void chrome.storage.local
        .get('settings')
        .then((res) => {
          const mode = normalizeThemeMode((res?.settings as { theme?: unknown } | undefined)?.theme);
          setThemeMode(mode);
          apply(mode);
        })
        .catch(() => {});
    }

    const onChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== 'local' || !changes.settings) return;
      const mode = normalizeThemeMode(
        (changes.settings.newValue as { theme?: unknown } | undefined)?.theme,
      );
      setThemeMode(mode);
      apply(mode);
    };

    chrome.storage?.onChanged?.addListener(onChanged);
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onMq = () => apply(themeMode);
    mq?.addEventListener('change', onMq);

    return () => {
      chrome.storage?.onChanged?.removeListener(onChanged);
      mq?.removeEventListener('change', onMq);
    };
  }, [themeMode]);

  // Cache current windowId so chrome.sidePanel.open can be called synchronously on user gesture.
  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.windows?.getCurrent) {
      chrome.windows
        .getCurrent()
        .then((win) => {
          cachedWindowIdRef.current = win.id;
        })
        .catch(() => {});
    }
  }, []);

  // Reuse the extension's selection + FloatingMenu controller directly.
  useEffect(() => {
    if (!originalUrl) return;
    const dispose = initSelectionController({
      getPageUrl: () => originalUrl,
      getPageTitle: () => pdfTitleRef.current,
      scrollContainer: scrollContainerRef.current,
      onBeforeSendAction: () => {
        if (
          typeof chrome !== 'undefined' &&
          chrome.sidePanel?.open &&
          cachedWindowIdRef.current !== undefined
        ) {
          chrome.sidePanel.open({ windowId: cachedWindowIdRef.current }).catch(() => {});
        }
      },
    });
    return dispose;
  }, [originalUrl]);

  // Load PDF document.
  useEffect(() => {
    if (!originalUrl) {
      setIsLoading(false);
      setLoadError('Missing or invalid PDF URL.');
      return;
    }

    let destroyed = false;
    setIsLoading(true);
    setLoadError(null);
    setIsScannedNotice(false);
    pageTextCacheRef.current.clear();

    const loadingTask = pdfjsLib.getDocument({
      url: originalUrl,
      withCredentials: true,
    });

    loadingTask.onPassword = (
      updatePassword: (password: string) => void,
      reason: number,
    ) => {
      setPasswordState({
        open: true,
        incorrect: reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD,
        resolver: updatePassword,
      });
    };

    void loadingTask.promise
      .then(async (doc) => {
        if (destroyed) {
          await doc.destroy();
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(1);
        setPageInput('1');

        try {
          const meta = await doc.getMetadata();
          const metaTitle = (meta?.info as { Title?: unknown } | undefined)?.Title;
          const resolvedTitle =
            typeof metaTitle === 'string' && metaTitle.trim()
              ? metaTitle.trim()
              : fallbackFilename;
          setPdfTitle(resolvedTitle);
          document.title = resolvedTitle;
        } catch {
          setPdfTitle(fallbackFilename);
          document.title = fallbackFilename;
        }

        try {
          const firstPage = await doc.getPage(1);
          const vp = firstPage.getViewport({ scale: 1 });
          setBasePageSize({ width: vp.width, height: vp.height });
        } catch {
          // Keep default letter dimensions
        }

        // Check first few pages for an embedded text layer.
        try {
          const checkCount = Math.min(3, doc.numPages);
          let hasAnyText = false;
          for (let p = 1; p <= checkCount; p += 1) {
            const page = await doc.getPage(p);
            const content = await page.getTextContent();
            const joined = content.items
              .map((item) => ('str' in item ? item.str : ''))
              .join('')
              .trim();
            if (joined.length > 0) {
              hasAnyText = true;
              break;
            }
          }
          if (!destroyed && !hasAnyText) {
            setIsScannedNotice(true);
          }
        } catch {
          // Ignore text check errors
        }

        if (!destroyed) {
          setIsLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (destroyed) return;
        setIsLoading(false);
        const msg = err instanceof Error ? err.message : 'Unable to load PDF.';
        setLoadError(msg);
      });

    return () => {
      destroyed = true;
      void loadingTask.destroy();
    };
  }, [originalUrl, fallbackFilename]);

  // Ctrl+F / Cmd+F shortcut for in-document search.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      } else if (event.key === 'Escape' && searchOpen) {
        setSearchOpen(false);
        setSearchQuery('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen]);

  // Run search across document pages.
  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!pdfDoc || !q) {
      setSearchMatches([]);
      setActiveSearchIdx(0);
      return;
    }

    let cancelled = false;
    void (async () => {
      const matches: SearchMatch[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p += 1) {
        if (cancelled) return;
        let text = pageTextCacheRef.current.get(p);
        if (text === undefined) {
          const page = await pdfDoc.getPage(p);
          const content = await page.getTextContent();
          text = content.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ')
            .toLowerCase();
          pageTextCacheRef.current.set(p, text);
        }
        let startIdx = 0;
        let occ = 0;
        while (startIdx < text.length) {
          const found = text.indexOf(q, startIdx);
          if (found === -1) break;
          matches.push({ pageNumber: p, occurrenceIndex: occ });
          occ += 1;
          startIdx = found + q.length;
        }
      }
      if (!cancelled) {
        setSearchMatches(matches);
        setActiveSearchIdx(0);
        if (matches.length > 0) {
          const firstPageEl = pageRefs.current.get(matches[0].pageNumber);
          firstPageEl?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, searchQuery]);

  const scrollToPage = useCallback(
    (targetPage: number) => {
      const clamped = Math.max(1, Math.min(targetPage, numPages || 1));
      setCurrentPage(clamped);
      setPageInput(String(clamped));
      const el = pageRefs.current.get(clamped);
      el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    },
    [numPages],
  );

  const handlePageVisible = useCallback((pageNumber: number) => {
    setCurrentPage(pageNumber);
    setPageInput(String(pageNumber));
  }, []);

  const handleFitWidth = () => {
    const containerWidth = scrollContainerRef.current?.clientWidth ?? window.innerWidth;
    const targetScale = Math.max(
      MIN_SCALE,
      Math.min(MAX_SCALE, (containerWidth - 48) / basePageSize.width),
    );
    setScale(Number(targetScale.toFixed(2)));
  };

  const handleOpenBuiltinViewer = () => {
    if (!originalUrl) return;
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime
        .sendMessage({ type: 'OPEN_ORIGINAL_PDF', url: originalUrl } satisfies RuntimeMessage)
        .catch(() => {
          window.location.href = originalUrl;
        });
    } else {
      window.location.href = originalUrl;
    }
  };

  const stepSearch = (delta: number) => {
    if (searchMatches.length === 0) return;
    const nextIdx = (activeSearchIdx + delta + searchMatches.length) % searchMatches.length;
    setActiveSearchIdx(nextIdx);
    const match = searchMatches[nextIdx];
    const el = pageRefs.current.get(match.pageNumber);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const activeMatch = searchMatches[activeSearchIdx];

  return (
    <div className="flex h-screen flex-col bg-[var(--ra-bg)] text-[var(--ra-text)]">
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ra-border)] bg-[var(--ra-surface)] px-3 py-2 shadow-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold" title={pdfTitle}>
            {pdfTitle}
          </span>
        </div>

        {/* Page navigation */}
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => scrollToPage(currentPage - 1)}
            disabled={currentPage <= 1}
            className="rounded border border-[var(--ra-border)] px-2 py-1 disabled:opacity-40"
            aria-label="Previous page"
          >
            Prev
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number.parseInt(pageInput, 10);
              if (!Number.isNaN(parsed)) {
                scrollToPage(parsed);
              }
            }}
            className="flex items-center gap-1"
          >
            <input
              type="text"
              inputMode="numeric"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              aria-label="Page number"
              className="w-11 rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-1.5 py-0.5 text-center text-xs"
            />
            <span className="text-[var(--ra-text-muted)]">/ {numPages || '–'}</span>
          </form>
          <button
            type="button"
            onClick={() => scrollToPage(currentPage + 1)}
            disabled={numPages === 0 || currentPage >= numPages}
            className="rounded border border-[var(--ra-border)] px-2 py-1 disabled:opacity-40"
            aria-label="Next page"
          >
            Next
          </button>
        </div>

        {/* Zoom + Search + Actions */}
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(MIN_SCALE, Number((s - SCALE_STEP).toFixed(2))))}
            className="rounded border border-[var(--ra-border)] px-2 py-1"
            aria-label="Zoom out"
          >
            −
          </button>
          <span className="w-11 text-center">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(MAX_SCALE, Number((s + SCALE_STEP).toFixed(2))))}
            className="rounded border border-[var(--ra-border)] px-2 py-1"
            aria-label="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            onClick={handleFitWidth}
            className="rounded border border-[var(--ra-border)] px-2 py-1"
          >
            Fit width
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => !v);
              window.setTimeout(() => searchInputRef.current?.focus(), 0);
            }}
            className="rounded border border-[var(--ra-border)] px-2 py-1"
            aria-label="Search document"
          >
            Search
          </button>
          {originalUrl && (
            <a
              href={originalUrl}
              download={fallbackFilename}
              className="rounded border border-[var(--ra-border)] px-2 py-1 no-underline text-inherit"
            >
              Download
            </a>
          )}
          {originalUrl && (
            <button
              type="button"
              data-testid="open-builtin-viewer"
              onClick={handleOpenBuiltinViewer}
              className="rounded bg-[var(--ra-primary)] px-2.5 py-1 font-medium text-[var(--ra-primary-text)] hover:bg-[var(--ra-primary-hover)]"
            >
              Open in Chrome&apos;s built-in viewer
            </button>
          )}
        </div>
      </header>

      {/* Search bar */}
      {searchOpen && (
        <div className="flex items-center gap-2 border-b border-[var(--ra-border)] bg-[var(--ra-surface)] px-3 py-1.5 text-xs">
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Find in PDF…"
            className="w-64 rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-1 text-xs"
          />
          <span className="text-[var(--ra-text-muted)]">
            {searchMatches.length > 0
              ? `${activeSearchIdx + 1} / ${searchMatches.length}`
              : searchQuery.trim()
                ? '0 matches'
                : ''}
          </span>
          <button
            type="button"
            onClick={() => stepSearch(-1)}
            disabled={searchMatches.length === 0}
            className="rounded border border-[var(--ra-border)] px-2 py-0.5 disabled:opacity-40"
          >
            Prev
          </button>
          <button
            type="button"
            onClick={() => stepSearch(1)}
            disabled={searchMatches.length === 0}
            className="rounded border border-[var(--ra-border)] px-2 py-0.5 disabled:opacity-40"
          >
            Next
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
            }}
            className="ml-auto rounded px-2 py-0.5 text-[var(--ra-text-muted)]"
          >
            Close
          </button>
        </div>
      )}

      {/* Scanned / image-only PDF notice */}
      {isScannedNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b border-[var(--ra-warning-border)] bg-[var(--ra-warning-bg)] px-3 py-2 text-xs text-[var(--ra-warning-text)]"
        >
          <span>
            This PDF appears to be scanned or image-only. Text cannot be selected because there is no
            embedded text layer.
          </span>
          <button
            type="button"
            onClick={() => setIsScannedNotice(false)}
            className="rounded border border-current px-2 py-0.5"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Scrollable Viewport */}
      <main ref={scrollContainerRef} className="relative flex-1 overflow-auto px-4 py-2">
        {isLoading && !loadError && (
          <div className="mx-auto my-12 max-w-md rounded-lg border border-[var(--ra-border)] bg-[var(--ra-surface)] p-6 text-center text-sm">
            Loading PDF…
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="mx-auto my-12 max-w-lg rounded-lg border border-[var(--ra-error-border)] bg-[var(--ra-error-bg)] p-5 text-sm text-[var(--ra-error-text)]"
          >
            <p className="font-semibold">Could not load PDF in Reading Assistant viewer</p>
            <p className="mt-1 text-xs opacity-90">{loadError}</p>
            {originalUrl?.startsWith('file://') && (
              <p className="mt-2 text-xs">
                Local file tip: open <code>chrome://extensions</code>, click <strong>Details</strong>{' '}
                on Reading Assistant, and enable <strong>Allow access to file URLs</strong>.
              </p>
            )}
            {originalUrl && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={handleOpenBuiltinViewer}
                  className="rounded bg-[var(--ra-primary)] px-3 py-1.5 text-xs font-medium text-[var(--ra-primary-text)]"
                >
                  Open in Chrome&apos;s built-in viewer
                </button>
              </div>
            )}
          </div>
        )}

        {pdfDoc &&
          !loadError &&
          Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNumber) => (
            <PageSlot
              key={pageNumber}
              pdfDoc={pdfDoc}
              pageNumber={pageNumber}
              scale={scale}
              defaultWidth={basePageSize.width}
              defaultHeight={basePageSize.height}
              searchQuery={searchQuery}
              activeMatchOnPage={
                activeMatch && activeMatch.pageNumber === pageNumber
                  ? activeMatch.occurrenceIndex
                  : null
              }
              registerPageRef={registerPageRef}
              onBecomeVisible={handlePageVisible}
            />
          ))}
      </main>

      {/* Password prompt modal */}
      {passwordState.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const resolver = passwordState.resolver;
              const pw = passwordInput;
              setPasswordInput('');
              setPasswordState({ open: false, incorrect: false, resolver: null });
              resolver?.(pw);
            }}
            className="w-full max-w-sm rounded-lg border border-[var(--ra-border)] bg-[var(--ra-surface)] p-4 shadow-lg"
          >
            <h2 className="text-sm font-semibold">Password required</h2>
            <p className="mt-1 text-xs text-[var(--ra-text-muted)]">
              Enter the password to open this PDF.
            </p>
            {passwordState.incorrect && (
              <p className="mt-1 text-xs text-[var(--ra-error-text)]">
                Incorrect password. Please try again.
              </p>
            )}
            <input
              type="password"
              autoFocus
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              className="mt-3 w-full rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2.5 py-1.5 text-sm"
              placeholder="PDF password"
            />
            <div className="mt-3 flex justify-end gap-2">
              {originalUrl && (
                <button
                  type="button"
                  onClick={handleOpenBuiltinViewer}
                  className="rounded border border-[var(--ra-border)] px-3 py-1 text-xs"
                >
                  Open in Chrome&apos;s viewer
                </button>
              )}
              <button
                type="submit"
                className="rounded bg-[var(--ra-primary)] px-3 py-1 text-xs font-medium text-[var(--ra-primary-text)]"
              >
                Unlock
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
