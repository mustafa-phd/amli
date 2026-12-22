/**
 * Zero-dependency composable DOM mock primitives for `.github/validators/*.mjs`.
 *
 * Canonical element signature: `createMockElement(tagName, id, options)`
 * Exports:
 * - `createMockElement(tagName = "div", id = "", options = {})`
 * - `createMockDocument(options = {})`
 * - `createNotificationMockDocument(options = {})`
 */

function dataAttrToCamel(attrName) {
  return attrName
    .slice(5)
    .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

function hasOrMatchesAttr(el, attrName, expectedValue) {
  let actual = el.getAttribute(attrName);
  if (actual === null && attrName.startsWith("data-") && el.dataset) {
    const camel = dataAttrToCamel(attrName);
    if (el.dataset[camel] !== undefined) {
      actual = String(el.dataset[camel]);
    }
  }
  if (expectedValue === undefined) {
    return actual !== null && actual !== "";
  }
  return actual === expectedValue;
}

function defaultMatchSelector(el, selector) {
  if (!el || el.nodeType !== 1 || typeof selector !== "string") return false;
  let s = selector.trim();
  if (!s) return false;
  if (s.startsWith(":scope > ")) {
    s = s.slice(9).trim();
  }
  if (s.startsWith("#")) {
    const idPart = s.slice(1).split(/[\s[.#:]/)[0];
    return el.id === idPart;
  }

  // Parse optional tag, optional .class tokens, and optional [attr] / [attr="val"] predicates
  let rest = s;
  const tagMatch = rest.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }

  let matchedAny = Boolean(tagMatch);
  while (rest.length > 0) {
    if (rest.startsWith(".")) {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) return false;
      if (!el.classList || !el.classList.contains(m[1])) return false;
      matchedAny = true;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith("[")) {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:=["']([^"']*)["'])?\]/);
      if (!m) return false;
      if (!hasOrMatchesAttr(el, m[1], m[2])) return false;
      matchedAny = true;
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return matchedAny;
}

function createDocumentFragment() {
  const children = [];
  return {
    nodeType: 11,
    __isFragment: true,
    children,
    appendChild(child) {
      if (!child) return child;
      if (child.__isFragment || child.nodeType === 11) {
        for (const c of child.children) children.push(c);
        child.children.length = 0;
      } else {
        children.push(child);
      }
      return child;
    }
  };
}

export function createMockElement(tagName = "div", id = "", options = {}) {
  const classes = new Set(
    Array.isArray(options.classes)
      ? options.classes.filter(Boolean)
      : typeof options.classes === "string"
        ? options.classes.split(/\s+/).filter(Boolean)
        : []
  );
  const attrs = new Map();
  const styles = new Map();
  const listeners = new Map();
  const children = [];
  let _innerHTML = "";
  let _textContent = "";

  const matchNode = (node, sel) => {
    if (typeof options.matchSelector === "function") {
      const custom = options.matchSelector(node, sel);
      if (typeof custom === "boolean") return custom;
    }
    return defaultMatchSelector(node, sel);
  };

  const style = {
    setProperty(k, v) {
      styles.set(k, String(v));
    },
    getPropertyValue(k) {
      return styles.get(k) || "";
    }
  };

  const el = {
    tagName: String(tagName || "div").toUpperCase(),
    nodeType: 1,
    id: String(id || ""),
    type: "",
    hidden: false,
    disabled: false,
    inert: false,
    open: false,
    checked: false,
    tabIndex: 0,
    value: "",
    title: "",
    content: "",
    dataset: {},
    style,
    children,
    listeners,
    parentNode: null,
    onclick: null,
    onchange: null,
    oninput: null,
    innerHTMLWrites: 0,
    focusCalls: 0,
    focusArgs: [],
    scrollIntoViewCalls: 0,
    scrollIntoViewArgs: [],
    clickCalls: 0,
    classList: {
      add(...names) {
        for (const n of names) {
          if (n) classes.add(n);
        }
      },
      remove(...names) {
        for (const n of names) classes.delete(n);
      },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) {
            classes.delete(name);
            return false;
          }
          classes.add(name);
          return true;
        }
        if (force) {
          classes.add(name);
          return true;
        }
        classes.delete(name);
        return false;
      },
      contains(name) {
        return classes.has(name);
      }
    },
    setAttribute(name, val) {
      const strVal = String(val);
      attrs.set(name, strVal);
      if (name === "class") {
        classes.clear();
        strVal.split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
      } else if (name === "id") {
        el.id = strVal;
      } else if (name.startsWith("data-")) {
        el.dataset[dataAttrToCamel(name)] = strVal;
      }
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    removeAttribute(name) {
      attrs.delete(name);
      if (name === "class") {
        classes.clear();
      } else if (name.startsWith("data-")) {
        delete el.dataset[dataAttrToCamel(name)];
      }
    },
    hasAttribute(name) {
      return attrs.has(name);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const list = listeners.get(evt.type) || [];
      for (const fn of list) fn(evt);
    },
    remove() {
      if (el.parentNode && Array.isArray(el.parentNode.children)) {
        const idx = el.parentNode.children.indexOf(el);
        if (idx !== -1) el.parentNode.children.splice(idx, 1);
      }
      el.parentNode = null;
    },
    appendChild(child) {
      if (!child) return child;
      if (child.__isFragment || child.nodeType === 11) {
        for (const c of child.children) {
          if (c && c.parentNode && c.parentNode !== el && typeof c.remove === "function") {
            c.remove();
          }
          children.push(c);
          if (c && typeof c === "object") c.parentNode = el;
        }
        child.children.length = 0;
        return child;
      }
      if (child.parentNode && child.parentNode !== el && typeof child.remove === "function") {
        child.remove();
      }
      children.push(child);
      if (typeof child === "object") child.parentNode = el;
      return child;
    },
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode && typeof child.remove === "function") child.remove();
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx === -1) children.push(child);
      else children.splice(idx, 0, child);
      if (typeof child === "object") child.parentNode = el;
      return child;
    },
    insertAdjacentElement(pos, target) {
      if (!target) return target;
      if (pos === "afterend" && el.parentNode && Array.isArray(el.parentNode.children)) {
        if (target.parentNode && typeof target.remove === "function") target.remove();
        const idx = el.parentNode.children.indexOf(el);
        if (idx !== -1) {
          el.parentNode.children.splice(idx + 1, 0, target);
          target.parentNode = el.parentNode;
        }
      } else if (pos === "beforebegin" && el.parentNode && Array.isArray(el.parentNode.children)) {
        if (target.parentNode && typeof target.remove === "function") target.remove();
        const idx = el.parentNode.children.indexOf(el);
        if (idx !== -1) {
          el.parentNode.children.splice(idx, 0, target);
          target.parentNode = el.parentNode;
        }
      } else if (pos === "afterbegin") {
        el.insertBefore(target, children[0] || null);
      } else if (pos === "beforeend") {
        el.appendChild(target);
      }
      return target;
    },
    insertAdjacentHTML() {},
    contains(node) {
      if (node === el) return true;
      for (const ch of children) {
        if (ch === node) return true;
        if (ch && typeof ch.contains === "function" && ch.contains(node)) return true;
      }
      return false;
    },
    closest(selector) {
      if (typeof options.closest === "function") {
        return options.closest(el, selector);
      }
      if (matchNode(el, selector)) return el;
      return el.parentNode && typeof el.parentNode.closest === "function"
        ? el.parentNode.closest(selector)
        : null;
    },
    focus(opts) {
      el.focusCalls += 1;
      el.focusArgs.push(opts);
    },
    blur() {},
    select() {},
    showModal() {
      el.open = true;
    },
    close() {
      el.open = false;
    },
    showPopover() {
      el._popoverOpen = true;
    },
    hidePopover() {
      el._popoverOpen = false;
    },
    matches(sel) {
      if (sel === ":popover-open") return Boolean(el._popoverOpen);
      return matchNode(el, sel);
    },
    click() {
      el.clickCalls += 1;
      if (typeof el.onclick === "function") el.onclick();
    },
    scrollIntoView(opts) {
      el.scrollIntoViewCalls += 1;
      el.scrollIntoViewArgs.push(opts);
    },
    querySelector(sel) {
      if (typeof options.querySelector === "function") {
        const custom = options.querySelector(el, sel);
        if (custom !== undefined) return custom;
      }
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const isDirectScope = typeof sel === "string" && sel.trim().startsWith(":scope > ");
      const walk = node => {
        if (!node || !Array.isArray(node.children)) return;
        for (const ch of node.children) {
          if (matchNode(ch, sel)) out.push(ch);
          if (!isDirectScope) walk(ch);
        }
      };
      walk(el);
      return out;
    },
    get childElementCount() {
      return children.length;
    },
    get lastElementChild() {
      return children[children.length - 1] || null;
    },
    get firstChild() {
      return children[0] || null;
    },
    get previousElementSibling() {
      if (!el.parentNode || !Array.isArray(el.parentNode.children)) return null;
      const idx = el.parentNode.children.indexOf(el);
      return idx > 0 ? el.parentNode.children[idx - 1] : null;
    },
    get isConnected() {
      return Boolean(el.parentNode);
    },
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(val) {
      el.innerHTMLWrites += 1;
      _innerHTML = String(val ?? "");
      children.length = 0;
      if (typeof options.onInnerHTML === "function") {
        options.onInnerHTML(el, _innerHTML);
      }
    },
    get textContent() {
      return _textContent;
    },
    set textContent(val) {
      _textContent = String(val ?? "");
    }
  };

  Object.defineProperty(el, "className", {
    get() {
      return Array.from(classes).join(" ");
    },
    set(v) {
      classes.clear();
      String(v || "").split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    }
  });

  if (options.props && typeof options.props === "object") {
    Object.assign(el, options.props);
  }

  return el;
}

function findInSubtree(root, id) {
  if (!root || !Array.isArray(root.children)) return null;
  for (const ch of root.children) {
    if (ch && ch.id === id) return ch;
    const found = findInSubtree(ch, id);
    if (found) return found;
  }
  return null;
}

export function createMockDocument(options = {}) {
  const byId = new Map();
  const bySelector = new Map();
  const dynamicEls = new Map();
  const baseElOpts = options.elementOptions || {};

  const make = (tagName = "div", id = "", elOpts = {}) => {
    const mergedOpts = { ...baseElOpts, ...elOpts };
    const el = createMockElement(tagName, id, mergedOpts);
    if (id) {
      byId.set(id, el);
      bySelector.set(`#${id}`, el);
    }
    return el;
  };

  if (Array.isArray(options.elements)) {
    for (const spec of options.elements) {
      if (typeof spec === "string") {
        make("div", spec);
      } else if (Array.isArray(spec)) {
        const [id, tag = "div", props] = spec;
        make(tag, id, props ? { props } : {});
      }
    }
  }

  const docEl = options.documentElement || createMockElement("html", "html", baseElOpts);
  const body = options.body || createMockElement("body", "body", baseElOpts);
  if (options.page) {
    body.dataset.page = options.page;
  }

  const dynamicIdSet = options.dynamicIds ? new Set(options.dynamicIds) : null;
  const dynamicContainers = Array.isArray(options.dynamicContainers) ? options.dynamicContainers : [];
  const treeRoots = Array.isArray(options.treeRoots) ? options.treeRoots : [];

  const lookupById = id => {
    if (byId.has(id)) return byId.get(id);
    for (const rootId of treeRoots) {
      const root = byId.get(rootId);
      const found = findInSubtree(root, id);
      if (found) return found;
    }
    if (dynamicIdSet && dynamicIdSet.has(id)) {
      const html = dynamicContainers
        .map(cid => byId.get(cid)?.innerHTML || "")
        .join("\n");
      if (html.includes(`id="${id}"`)) {
        if (!dynamicEls.has(id)) {
          dynamicEls.set(id, createMockElement("div", id, baseElOpts));
        }
        return dynamicEls.get(id);
      }
    }
    return null;
  };

  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: docEl,
    body,
    getElementById(id) {
      return lookupById(id);
    },
    querySelector(sel) {
      if (typeof sel === "string" && sel.startsWith("#")) {
        const spaceIdx = sel.indexOf(" ");
        if (spaceIdx === -1) {
          const hit = lookupById(sel.slice(1));
          if (hit) return hit;
        } else {
          const root = lookupById(sel.slice(1, spaceIdx));
          if (root) return root.querySelector(sel.slice(spaceIdx + 1));
          return null;
        }
      }
      if (typeof options.querySelector === "function") {
        return options.querySelector(sel, { byId, bySelector, dynamicEls, doc });
      }
      return null;
    },
    querySelectorAll(sel) {
      if (typeof sel === "string" && sel.startsWith("#")) {
        const spaceIdx = sel.indexOf(" ");
        if (spaceIdx === -1) {
          const el = lookupById(sel.slice(1));
          return el ? [el] : [];
        }
        const root = lookupById(sel.slice(1, spaceIdx));
        return root ? root.querySelectorAll(sel.slice(spaceIdx + 1)) : [];
      }
      if (typeof options.querySelectorAll === "function") {
        return options.querySelectorAll(sel, { byId, bySelector, dynamicEls, doc });
      }
      return [];
    },
    createElement(tag) {
      return createMockElement(tag, "", baseElOpts);
    },
    createTextNode(txt) {
      return { nodeType: 3, nodeValue: String(txt ?? "") };
    },
    createDocumentFragment() {
      return createDocumentFragment();
    },
    addEventListener() {},
    removeEventListener() {}
  };

  return { doc, byId, bySelector, docEl, body, dynamicEls, make };
}

export function createNotificationMockDocument(options = {}) {
  const {
    page = "times",
    extraElements = [],
    readyState,
    ...rest
  } = options;

  const baseElements = [
    ["notifBtn", "button"],
    ["notifIcon", "svg"],
    ["notifStateBadge", "span"],
    ["notifStatusText", "p"],
    ["notifRecoverySteps", "ol", { hidden: true }],
    ["notifDefaultLocWarn", "div", { hidden: true }],
    ["notifEnableBtn", "button", { hidden: true }],
    ["notifDisableBtn", "button"],
    ["adhanBanner", "div", { hidden: true }],
    ["adhanBannerText", "span"],
    ["adhanBannerPlayBtn", "button", { hidden: true }],
    ["adhanStopBtn", "button"],
    ["adhanBannerCloseBtn", "button"]
  ];

  const dom = createMockDocument({
    ...rest,
    page,
    elements: [...baseElements, ...extraElements]
  });

  if (readyState !== undefined) {
    dom.doc.readyState = readyState;
  }

  return dom;
}

export function createTasbihMockDocument(options = {}) {
  const {
    page = "times",
    modalHidden = true,
    extraElements = [],
    ...rest
  } = options;

  const baseElements = [
    ["tasbihModalRoot", "dialog", { hidden: modalHidden }],
    ["tasbihModalDialog", "div"],
    ["tasbihResetModalRoot", "dialog", { hidden: true }],
    ["tasbihResetModalDialog", "div"],
    ["tasbihResetConfirmText", "p"],
    ["tasbihResetCancelBtn", "button"],
    ["tasbihResetConfirmBtn", "button"],
    ["tasbihCustomModalRoot", "dialog", { hidden: true }],
    ["tasbihCustomModalDialog", "div"],
    ["tasbihCustomDlgTitle", "h3"],
    ["tasbihCustomSaveLabel", "span"],
    ["tasbihCustomLabelInput", "input"],
    ["tasbihCustomTargetInput", "input"],
    ["tasbihCustomTargetGroup", "div"],
    ["tasbihCustomStagesList", "div", { hidden: true }],
    ["tasbihCustomAddStageBtn", "button"],
    ["tasbihPresetSelect", "button"],
    ["tasbihPresetLabel", "span"],
    ["tasbihPresetMenu", "div", { hidden: true }],
    ["tasbihSavedList", "div", { hidden: true }],
    ["tasbihStages", "div", { hidden: true }],
    ["tasbihCompleteBanner", "div", { hidden: true }],
    ["tasbihCompleteMsg", "span"],
    ["tasbihDhikrLabel", "div"],
    ["tasbihTapBtn", "button"],
    ["tasbihCountMain", "span"],
    ["tasbihCountSub", "span"],
    ["tasbihTotalLine", "div", { hidden: true }],
    ["tasbihRingFill", "circle"],
    ["tasbihUndoBtn", "button"],
    ["tasbihResetBtn", "button"],
    ["tasbihAddCustomBtn", "button"],
    ["tasbihDailyTotal", "span"],
    ["a11yStatus", "div"]
  ];

  return createMockDocument({
    ...rest,
    page,
    elements: [...baseElements, ...extraElements]
  });
}
