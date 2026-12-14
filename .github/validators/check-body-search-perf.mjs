import vm from "node:vm";
import { isDirectExecution, readJson, readText } from "./lib/load-data.mjs";
import { formatArCount } from "../../assets/js/state.js";
import {
  normAr,
  normArSearch,
  getItemTemporalCategory,
  getItemTemporalLabel,
  precomputeNormFields,
  precomputeSearchFields,
  matchesAllTokens,
  titleMatchRank,
  debounce,
  escapeHtml,
  isPublishablePractice,
  comparePendingOrder,
  hasValidArabicString,
  hasArabicText,
  isOtherDeedsItem,
  CANONICAL_SHELF_ORDER,
  getCanonicalShelf
} from "../../assets/js/core-app.js";

function sliceBetween(src, startMarker, endMarker, label) {
  const start = src.indexOf(startMarker);
  if (start === -1) throw new Error(`Missing start marker for ${label}: ${startMarker}`);
  const end = endMarker ? src.indexOf(endMarker, start + startMarker.length) : src.length;
  if (end === -1) throw new Error(`Missing end marker for ${label}: ${endMarker}`);
  return src.slice(start, end);
}

function createMockIndexedDb(initialRecords = {}) {
  const storeData = new Map(Object.entries(initialRecords));
  const stats = {
    transactions: 0,
    readonlyTx: 0,
    readwriteTx: 0,
    gets: 0,
    puts: 0,
    deletes: 0,
    getAllKeys: 0
  };
  let failNextTransaction = false;

  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => {},
    close: () => {},
    transaction(storeName, mode) {
      if (failNextTransaction) {
        failNextTransaction = false;
        throw new Error("Simulated IDB transaction failure");
      }
      stats.transactions++;
      if (mode === "readonly") stats.readonlyTx++;
      else stats.readwriteTx++;

      const tx = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore(name) {
          if (name !== storeName) throw new Error(`Unexpected store: ${name}`);
          return {
            get(key) {
              stats.gets++;
              const req = { result: undefined, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                req.result = storeData.get(String(key));
                if (typeof req.onsuccess === "function") req.onsuccess();
              });
              return req;
            },
            put(val, key) {
              stats.puts++;
              storeData.set(String(key), val);
              return {};
            },
            delete(key) {
              stats.deletes++;
              storeData.delete(String(key));
              return {};
            },
            getAllKeys() {
              stats.getAllKeys++;
              const req = { result: undefined, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                req.result = Array.from(storeData.keys());
                if (typeof req.onsuccess === "function") req.onsuccess();
              });
              return req;
            }
          };
        }
      };
      queueMicrotask(() => {
        queueMicrotask(() => {
          if (typeof tx.oncomplete === "function") tx.oncomplete();
        });
      });
      return tx;
    }
  };

  const indexedDB = {
    open() {
      const req = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => {
        if (typeof req.onsuccess === "function") req.onsuccess();
      });
      return req;
    }
  };

  return {
    indexedDB,
    storeData,
    stats,
    setFailNextTransaction(val) {
      failNextTransaction = Boolean(val);
    }
  };
}

function loadCoreIdbHarness(mockIdb) {
  const coreSrc = readText("assets/js/core-app.js");
  const idbSlice = sliceBetween(
    coreSrc,
    "const MAFATIH_IDB_NAME =",
    "\nfunction hydrateCatalogState(",
    "core-app IDB helpers"
  );
  const sandbox = {
    indexedDB: mockIdb.indexedDB,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Promise,
    Date,
    queueMicrotask,
    console
  };
  const ctx = vm.createContext(sandbox);
  return vm.runInContext(
    `const bodySearchIndexCache = new Map();\n${idbSlice}\n;({
      bodySearchIndexCache,
      readDetailFromIdb,
      readDetailsBatchFromIdb,
      writeDetailToIdb,
      writeChunkToIdb,
      deleteDetailKeysFromIdb,
      readCachedDetailKeysFromIdb
    });`,
    ctx,
    { filename: "assets/js/core-app.js#idb" }
  );
}

function createDomStub() {
  const makeEl = (id = "") => {
    const attrs = new Map();
    const el = {
      id,
      className: "",
      dataset: {},
      children: [],
      textContent: "",
      value: "",
      hidden: false,
      type: "",
      onclick: null,
      _innerHTML: "",
      _innerHtmlClearCount: 0,
      get innerHTML() {
        return this._innerHTML;
      },
      set innerHTML(val) {
        if (val === "") {
          this._innerHtmlClearCount++;
          this.children = [];
        }
        this._innerHTML = String(val);
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      appendChild(child) {
        if (child && child._isFragment) {
          for (const c of child.children) this.children.push(c);
          child.children = [];
        } else if (child) {
          this.children.push(child);
        }
        return child;
      },
      addEventListener() {},
      focus() {}
    };
    return el;
  };

  const elements = new Map([
    ["#globalSearchGrid", makeEl("globalSearchGrid")],
    ["#globalSearchCount", makeEl("globalSearchCount")],
    ["#globalSearchLoadMoreBtn", makeEl("globalSearchLoadMoreBtn")],
    ["#bodySearchStatus", makeEl("bodySearchStatus")],
    ["#bodySearchToggle", makeEl("bodySearchToggle")],
    ["#searchAllActsLabel", makeEl("searchAllActsLabel")],
    ["#globalSearchInput", makeEl("globalSearchInput")],
    ["#recentQueriesTray", makeEl("recentQueriesTray")],
    ["#recentQueriesList", makeEl("recentQueriesList")],
    ["#clearGlobalSearch", makeEl("clearGlobalSearch")]
  ]);

  const $ = sel => elements.get(sel) || null;
  const document = {
    createElement(tag) {
      const el = makeEl();
      el.tagName = String(tag).toUpperCase();
      return el;
    },
    createDocumentFragment() {
      return {
        _isFragment: true,
        children: [],
        appendChild(child) {
          this.children.push(child);
          return child;
        }
      };
    }
  };
  return { $, document, elements };
}

function loadCalendarSearchHarness({ items, allDetailsById }) {
  const calSrc = readText("assets/js/pages/calendar.js");
  const getMatchesSlice = sliceBetween(
    calSrc,
    "const GLOBAL_SEARCH_PAGE_SIZE =",
    "\nfunction getDayMatches(",
    "calendar.js getGlobalSearchMatches"
  );
  const bodySearchSlice = sliceBetween(
    calSrc,
    "const MAFATIH_RECENT_SEARCHES_KEY =",
    "\nfunction renderCalendarPage(",
    "calendar.js body search"
  );

  const dom = createDomStub();
  const bodySearchIndexCache = new Map();
  const itemDetailCache = new Map();
  const counters = {
    idbKeyReads: 0,
    idbBatchReads: 0,
    snippetCalls: 0,
    metaSearchCalls: 0
  };

  const state = {
    dataLoaded: true,
    data: items,
    globalSearch: "",
    globalSearchTemporal: "all",
    globalSearchType: "all",
    globalSearchCategory: "all",
    globalSearchLimit: 25,
    bodyTextSearchEnabled: true,
    recentSearches: [],
    hijri: { year: 1447, month: 1, day: 1 }
  };

  const readCachedDetailKeysFromIdb = async () => {
    counters.idbKeyReads++;
    return Array.from(allDetailsById.keys());
  };

  const readDetailsBatchFromIdb = async itemIds => {
    counters.idbBatchReads++;
    const out = new Map();
    for (const id of itemIds) {
      const key = String(id);
      const detail = allDetailsById.get(key);
      if (detail) out.set(key, detail);
    }
    return out;
  };

  const sandbox = {
    $,
    document: dom.document,
    state,
    itemDetailCache,
    bodySearchIndexCache,
    normAr,
    normArSearch,
    getItemTemporalCategory,
    getItemTemporalLabel,
    matchesAllTokens,
    titleMatchRank,
    debounce,
    escapeHtml,
    formatArCount,
    isPublishablePractice,
    comparePendingOrder,
    hasValidArabicString,
    hasArabicText,
    isOtherDeedsItem,
    CANONICAL_SHELF_ORDER,
    getCanonicalShelf,
    isItemInAnyCollection: () => false,
    renderDataPending: () => {},
    openItemReader: () => {},
    closeHeaderPopovers: () => {},
    dismissToast: () => {},
    announceStatus: () => {},
    hideAndMoveFocus: el => {
      if (el) el.hidden = true;
    },
    ic: () => "",
    readCachedDetailKeysFromIdb,
    readDetailsBatchFromIdb,
    setTimeout,
    clearTimeout,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Math,
    Promise,
    JSON,
    console
  };
  function $(sel) {
    return dom.$(sel);
  }
  sandbox.$ = $;

  const ctx = vm.createContext(sandbox);
  const api = vm.runInContext(
    `${getMatchesSlice}\n${bodySearchSlice}\n;
    const _origExtractSnippet = extractHighlightedSnippet;
    extractHighlightedSnippet = function(rawText, tokens, maxLen) {
      __counters.snippetCalls++;
      return _origExtractSnippet(rawText, tokens, maxLen);
    };
    const _origGetMeta = getGlobalSearchMatches;
    getGlobalSearchMatches = function(q, tf, typeF, catF) {
      __counters.metaSearchCalls++;
      return _origGetMeta(q, tf, typeF, catF);
    };
    ({
      BODY_SEARCH_CHUNK_SIZE,
      GLOBAL_SEARCH_PAGE_SIZE,
      extractDetailBodyText,
      extractHighlightedSnippet: _origExtractSnippet,
      getGlobalSearchMatches: _origGetMeta,
      scanCachedDetailsForBodyMatches,
      renderGlobalSearchResults,
      renderGlobalSearchResultsDom,
      getActiveBodyMatches: () => activeBodyMatchesById,
      getScanToken: () => bodySearchScanToken,
      bumpScanToken: () => ++bodySearchScanToken,
      isScanComplete: () => activeBodyScanComplete
    });`,
    Object.assign(ctx, { __counters: counters }),
    { filename: "assets/js/pages/calendar.js#search" }
  );

  return { api, state, dom, counters, bodySearchIndexCache, itemDetailCache };
}

async function waitForScanComplete(api, timeoutMs = 5000) {
  const start = Date.now();
  while (!api.isScanComplete()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for body search scan to complete");
    }
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

export async function validateBodySearchPerf(datasets) {
  const errors = [];
  const index = datasets?.index ?? readJson("data/mafatih_index.json");
  if (!Array.isArray(index) || index.length === 0) {
    errors.push("data/mafatih_index.json must be a non-empty array");
    return { name: "body-search-perf", ok: false, errors, summary: "empty catalog" };
  }

  // 1. Verify readDetailsBatchFromIdb & bodySearchIndexCache invalidation in core-app.js
  const mockIdb = createMockIndexedDb({
    "1": { detail: { arabic_text: "نص واحد" }, updatedAt: 1 },
    "2": { detail: { arabic_text: "نص اثنان" }, updatedAt: 1 },
    "3": { detail: { arabic_text: "نص ثلاثة" }, updatedAt: 1 }
  });
  const idbApi = loadCoreIdbHarness(mockIdb);

  const batchMap = await idbApi.readDetailsBatchFromIdb(["1", "2", "3", "2", "999"]);
  if (mockIdb.stats.readonlyTx !== 1) {
    errors.push(`readDetailsBatchFromIdb opened ${mockIdb.stats.readonlyTx} readonly transactions (expected 1)`);
  }
  if (mockIdb.stats.gets !== 4) {
    errors.push(`readDetailsBatchFromIdb issued ${mockIdb.stats.gets} store.get calls for 4 unique keys (expected 4)`);
  }
  if (batchMap.size !== 3 || batchMap.get("1")?.arabic_text !== "نص واحد" || batchMap.get("3")?.arabic_text !== "نص ثلاثة") {
    errors.push(`readDetailsBatchFromIdb returned unexpected map size/values: size=${batchMap.size}`);
  }

  const emptyBatch = await idbApi.readDetailsBatchFromIdb([]);
  if (emptyBatch.size !== 0 || mockIdb.stats.readonlyTx !== 1) {
    errors.push("readDetailsBatchFromIdb([]) must return empty Map without opening a transaction");
  }

  mockIdb.setFailNextTransaction(true);
  const errBatch = await idbApi.readDetailsBatchFromIdb(["1"]);
  if (errBatch.size !== 0) {
    errors.push("readDetailsBatchFromIdb must return empty Map on transaction error");
  }

  // Verify cache invalidation hooks on writeDetailToIdb, writeChunkToIdb, deleteDetailKeysFromIdb
  for (const k of ["1", "2", "3", "4", "5"]) {
    idbApi.bodySearchIndexCache.set(k, { rawBody: `raw ${k}`, normBody: `raw ${k}` });
  }
  await idbApi.writeDetailToIdb(1, { arabic_text: "تحديث ١" });
  if (idbApi.bodySearchIndexCache.has("1") || !idbApi.bodySearchIndexCache.has("2")) {
    errors.push("writeDetailToIdb failed to invalidate only key '1' in bodySearchIndexCache");
  }
  await idbApi.writeChunkToIdb({ "2": { arabic_text: "تحديث ٢" }, "3": { arabic_text: "تحديث ٣" } });
  if (idbApi.bodySearchIndexCache.has("2") || idbApi.bodySearchIndexCache.has("3") || !idbApi.bodySearchIndexCache.has("4")) {
    errors.push("writeChunkToIdb failed to invalidate keys '2' and '3' in bodySearchIndexCache");
  }
  await idbApi.deleteDetailKeysFromIdb(["4"]);
  if (idbApi.bodySearchIndexCache.has("4") || !idbApi.bodySearchIndexCache.has("5")) {
    errors.push("deleteDetailKeysFromIdb failed to invalidate key '4' in bodySearchIndexCache");
  }

  const coreSrc = readText("assets/js/core-app.js");
  if (!/itemDetailCache\.delete\(idStr\);\s*bodySearchIndexCache\.delete\(String\(idStr\)\);/.test(coreSrc)) {
    errors.push("core-app.js stale-bucket pruning must invalidate bodySearchIndexCache alongside itemDetailCache");
  }
  if (!/async function readDetailFromIdb\(itemId\)/.test(coreSrc)) {
    errors.push("core-app.js must preserve readDetailFromIdb for single-item readers");
  }

  // 2. Load full 696-item catalog and all 15 detail chunks for end-to-end parity & perf checks
  const items = index.map(it => ({ ...it }));
  precomputeNormFields(items);
  precomputeSearchFields(items);

  const allDetailsById = new Map();
  for (let i = 0; i < 15; i++) {
    const chunk = readJson(`data/details/chunk_${i}.json`);
    for (const [k, detail] of Object.entries(chunk)) {
      if (detail) allDetailsById.set(String(k), detail);
    }
  }

  const harness = loadCalendarSearchHarness({ items, allDetailsById });
  const { api, state, dom, counters } = harness;

  if (api.BODY_SEARCH_CHUNK_SIZE !== 120) {
    errors.push(`BODY_SEARCH_CHUNK_SIZE must be 120 (got ${api.BODY_SEARCH_CHUNK_SIZE})`);
  }

  const computeReference = query => {
    const qNorm = normArSearch(query);
    const tokens = qNorm.split(" ");
    const metaMatches = api.getGlobalSearchMatches(query, "all", "all");
    const metaIds = new Set(metaMatches.map(it => it.id));
    const byId = new Map();
    for (const it of items) {
      if (isPublishablePractice(it)) byId.set(String(it.id), it);
    }
    const bodyMatches = new Map();
    for (const [key, detail] of allDetailsById.entries()) {
      const it = byId.get(key);
      if (!it) continue;
      const rawBody = api.extractDetailBodyText(detail);
      if (!rawBody) continue;
      const normBody = normArSearch(rawBody);
      if (!matchesAllTokens(normBody, tokens)) continue;
      bodyMatches.set(it.id, {
        item: it,
        snippetHtml: api.extractHighlightedSnippet(rawBody, tokens)
      });
    }
    const combined = metaMatches.map(it => ({
      id: it.id,
      snippetHtml: bodyMatches.get(it.id)?.snippetHtml || ""
    }));
    bodyMatches.forEach((hit, id) => {
      if (!metaIds.has(id)) {
        combined.push({ id, snippetHtml: hit.snippetHtml });
      }
    });
    return { combined, bodyMatchCount: bodyMatches.size };
  };

  // Query 1 (cold): "اللهم"
  const ref1 = computeReference("اللهم");
  const grid = dom.elements.get("#globalSearchGrid");
  const loadMoreBtn = dom.elements.get("#globalSearchLoadMoreBtn");

  state.globalSearch = "اللهم";
  state.globalSearchLimit = 25;
  grid._innerHtmlClearCount = 0;
  counters.idbKeyReads = 0;
  counters.idbBatchReads = 0;
  counters.snippetCalls = 0;
  counters.metaSearchCalls = 0;

  api.renderGlobalSearchResults({ announce: true });
  await waitForScanComplete(api);

  const coldTx = counters.idbKeyReads + counters.idbBatchReads;
  if (coldTx > 7) {
    errors.push(`Cold search for "اللهم" used ${coldTx} IDB transactions (expected <= 7)`);
  }
  if (counters.snippetCalls > 25) {
    errors.push(`Cold search for "اللهم" called extractHighlightedSnippet ${counters.snippetCalls} times (expected <= 25)`);
  }
  if (grid._innerHtmlClearCount > 3) {
    errors.push(`Cold search for "اللهم" rebuilt #globalSearchGrid ${grid._innerHtmlClearCount} times (expected <= 3)`);
  }
  if (counters.metaSearchCalls !== 1) {
    errors.push(`Cold search for "اللهم" called getGlobalSearchMatches ${counters.metaSearchCalls} times (expected 1)`);
  }

  const coldCards = grid.children.map(w => ({
    id: Number(w.children[0].dataset.itemId),
    snippetHtml: (w.children[0].innerHTML.match(/<p class="gs-snippet">([\s\S]*?)<\/p>/) || [, ""])[1]
  }));
  const ref1Page1 = ref1.combined.slice(0, 25);
  if (api.getActiveBodyMatches().size !== ref1.bodyMatchCount) {
    errors.push(`"اللهم" body match count mismatch: got ${api.getActiveBodyMatches().size}, expected ${ref1.bodyMatchCount}`);
  }
  if (coldCards.length !== ref1Page1.length) {
    errors.push(`"اللهم" visible card count mismatch: got ${coldCards.length}, expected ${ref1Page1.length}`);
  } else {
    for (let i = 0; i < ref1Page1.length; i++) {
      if (coldCards[i].id !== ref1Page1[i].id || coldCards[i].snippetHtml !== ref1Page1[i].snippetHtml) {
        errors.push(`"اللهم" page 1 parity mismatch at index ${i}: got id=${coldCards[i].id}, expected id=${ref1Page1[i].id}`);
        break;
      }
    }
  }

  // Load More click: must not restart scan or issue IDB reads, and only compute snippets for newly visible cards
  const txBeforeLoadMore = counters.idbKeyReads + counters.idbBatchReads;
  const snippetsBeforeLoadMore = counters.snippetCalls;
  loadMoreBtn.onclick();
  const txAfterLoadMore = counters.idbKeyReads + counters.idbBatchReads;
  const newSnippetsOnLoadMore = counters.snippetCalls - snippetsBeforeLoadMore;
  if (txAfterLoadMore !== txBeforeLoadMore) {
    errors.push(`Load More triggered ${txAfterLoadMore - txBeforeLoadMore} extra IDB transactions (expected 0)`);
  }
  if (grid.children.length !== 50) {
    errors.push(`Load More rendered ${grid.children.length} cards (expected 50)`);
  }
  if (newSnippetsOnLoadMore > 25) {
    errors.push(`Load More computed ${newSnippetsOnLoadMore} snippets (expected <= 25 for new page only)`);
  }

  // Query 2 (warm): "الرحمن"
  const ref2 = computeReference("الرحمن");
  state.globalSearch = "الرحمن";
  state.globalSearchLimit = 25;
  grid._innerHtmlClearCount = 0;
  counters.idbKeyReads = 0;
  counters.idbBatchReads = 0;
  counters.snippetCalls = 0;
  counters.metaSearchCalls = 0;

  api.renderGlobalSearchResults({ announce: true });
  await waitForScanComplete(api);

  const warmTx = counters.idbKeyReads + counters.idbBatchReads;
  if (warmTx > 1 || counters.idbBatchReads !== 0) {
    errors.push(`Warm search for "الرحمن" used ${warmTx} IDB transactions (${counters.idbBatchReads} batch reads; expected <= 1 total, 0 batch)`);
  }
  if (counters.snippetCalls > 25) {
    errors.push(`Warm search for "الرحمن" called extractHighlightedSnippet ${counters.snippetCalls} times (expected <= 25)`);
  }
  if (grid._innerHtmlClearCount > 3) {
    errors.push(`Warm search for "الرحمن" rebuilt #globalSearchGrid ${grid._innerHtmlClearCount} times (expected <= 3)`);
  }

  const warmCards = grid.children.map(w => ({
    id: Number(w.children[0].dataset.itemId),
    snippetHtml: (w.children[0].innerHTML.match(/<p class="gs-snippet">([\s\S]*?)<\/p>/) || [, ""])[1]
  }));
  const ref2Page1 = ref2.combined.slice(0, 25);
  if (api.getActiveBodyMatches().size !== ref2.bodyMatchCount) {
    errors.push(`"الرحمن" body match count mismatch: got ${api.getActiveBodyMatches().size}, expected ${ref2.bodyMatchCount}`);
  }
  if (warmCards.length !== ref2Page1.length) {
    errors.push(`"الرحمن" visible card count mismatch: got ${warmCards.length}, expected ${ref2Page1.length}`);
  } else {
    for (let i = 0; i < ref2Page1.length; i++) {
      if (warmCards[i].id !== ref2Page1[i].id || warmCards[i].snippetHtml !== ref2Page1[i].snippetHtml) {
        errors.push(`"الرحمن" page 1 parity mismatch at index ${i}: got id=${warmCards[i].id}, expected id=${ref2Page1[i].id}`);
        break;
      }
    }
  }

  // Cancellation test: bumping scan token cancels in-flight scan
  const staleToken = api.bumpScanToken();
  const scanPromise = api.scanCachedDetailsForBodyMatches(["الله"], new Set(), staleToken, () => {});
  api.bumpScanToken();
  const cancelRes = await scanPromise;
  if (!cancelRes.cancelled) {
    errors.push("scanCachedDetailsForBodyMatches did not cancel when scanToken became stale");
  }

  return {
    name: "body-search-perf",
    ok: errors.length === 0,
    errors,
    summary: `cold=${coldTx} IDB tx, warm=${warmTx} IDB tx, parity verified (${ref1.bodyMatchCount} & ${ref2.bodyMatchCount} body matches, lazy snippets <= 25)`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateBodySearchPerf();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
