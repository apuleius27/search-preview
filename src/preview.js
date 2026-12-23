var { ExtensionCommon } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionCommon.sys.mjs",
);
// Thunderbird moved the message parser from resource to moz-src.
var MsgHdrProcessor;
try {
  ({ MsgHdrProcessor } = ChromeUtils.importESModule(
    "moz-src:///comm/mail/components/extensions/ExtensionMessages.sys.mjs",
  ));
} catch {
  ({ MsgHdrProcessor } = ChromeUtils.importESModule("resource:///modules/ExtensionMessages.sys.mjs"));
}

// Pick a single representation of each multipart/alternative. Stop at
// attachments, including forwarded emails, so their contents stay separate.
function messageParts(root) {
  const files = [];
  function walk(part) {
    if (part.isAttachment) {
      files.push(part);
      return [];
    }
    const type = part.headers.contentType;
    if (type.mediatype === "multipart") {
      const groups = (part.subParts || []).map(walk);
      if (type.subtype === "alternative") {
        return (
          groups.find((group) => group.some((item) => item.html)) ||
          groups.find((group) => group.length) ||
          []
        );
      }
      return groups.flat();
    }
    if (type.mediatype !== "text" || !part.body || !["plain", "html"].includes(type.subtype))
      return [];
    return [{ html: type.subtype === "html", text: part.body.replace(/\r\n?/g, "\n") }];
  }
  return { sections: walk(root), files };
}

const tags = new Set(
  (
    "p div span section article header footer address main aside h1 h2 h3 h4 h5 h6 " +
    "br wbr hr strong em b i s u del ins small sub sup blockquote pre code kbd samp tt " +
    "ul ol li dl dt dd table thead tbody tfoot tr th td caption col colgroup center"
  ).split(" "),
);
const styles = (
  "color background-color font-weight font-style font-size font-family text-align " +
  "text-decoration-line vertical-align line-height white-space border-collapse border-spacing " +
  "list-style-type"
).split(" ");
for (const side of ["top", "bottom", "left", "right"]) {
  styles.push("padding-" + side, "margin-" + side);
  for (const prop of ["color", "width", "style"]) styles.push("border-" + side + "-" + prop);
}

// Parse offline and reconstruct only passive layout elements. Never put
// sender-controlled markup, selectors or resource URLs into the chrome UI.
function formatted(target, source, terms) {
  const d = target.ownerDocument;
  const parser = Cc["@mozilla.org/parserutils;1"].getService(Ci.nsIParserUtils);
  const inert = d.implementation.createHTMLDocument("");
  const input = parser.parseFragment(
    source,
    Ci.nsIParserUtils.SanitizerDropForms |
      Ci.nsIParserUtils.SanitizerAllowStyle |
      Ci.nsIParserUtils.SanitizerDropMedia,
    false,
    null,
    inert.body,
  );
  let budget = 12000;
  function copy(parent, node, depth) {
    if (--budget < 0 || depth > 64) throw new Error("Complex message");
    if (node.nodeType === 3) {
      if (!terms.length || !node.data.trim()) parent.append(node.data);
      else {
        const fragment = d.createDocumentFragment();
        paint(fragment, node.data, terms);
        parent.append(fragment);
      }
      return;
    }
    const tag = node.localName;
    if (
      !tag ||
      [
        "style",
        "script",
        "template",
        "head",
        "title",
        "svg",
        "math",
        "object",
        "iframe",
        "noscript",
      ].includes(tag)
    )
      return;
    let out = parent;
    if (tags.has(tag) || tag === "font" || tag === "a") {
      out = d.createElementNS("http://www.w3.org/1999/xhtml", tags.has(tag) ? tag : "span");
      if (tag === "td" || tag === "th") {
        out.colSpan = Math.min(node.colSpan || 1, 50);
        out.rowSpan = Math.min(node.rowSpan || 1, 100);
      }
      if (/^(rtl|ltr|auto)$/.test(node.dir)) out.dir = node.dir;
      const align = node.getAttribute("align");
      if (/^(left|right|center|justify)$/.test(align)) out.style.textAlign = align;
      for (const [attr, prop] of [
        ["bgcolor", "backgroundColor"],
        ["color", "color"],
      ]) {
        const value = node.getAttribute(attr);
        if (value && /^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(value)) out.style[prop] = value;
      }
      for (const prop of styles) {
        const v = node.style?.getPropertyValue(prop);
        if (!v || v.length > 150 || /[\\@]|(?:url|var|env|attr|image|element)\s*\(/i.test(v))
          continue;
        if (
          /^-|[0-9]{4}|\b(?:inherit|revert|unset)\b/.test(v) &&
          /padding|margin|size|height|width/.test(prop)
        )
          continue;
        out.style.setProperty(prop, v);
      }
      parent.append(out);
    }
    for (const child of node.childNodes) copy(out, child, depth + 1);
  }
  try {
    for (const child of input.childNodes) copy(target, child, 0);
    if (target.textContent.trim()) return;
  } catch {
    target.replaceChildren();
  }
  target.style.whiteSpace = "pre-wrap";
  paint(
    target,
    parser.convertToPlainText(source, Ci.nsIDocumentEncoder.OutputLFLineBreak, 0).trim() ||
      "Open the message to view its content.",
    terms,
  );
}

function showFiles(bar, files) {
  bar.replaceChildren();
  bar.hidden = !files.length;
  if (!files.length) return;
  const d = bar.ownerDocument;
  const label = d.createElementNS("http://www.w3.org/1999/xhtml", "strong");
  label.textContent = files.length === 1 ? "1 attachment" : files.length + " attachments";
  bar.append(label);
  const formatter = MailUtils.formatFileSize
    ? MailUtils
    : Cc["@mozilla.org/messenger;1"].createInstance(Ci.nsIMessenger);
  for (const file of files) {
    const chip = d.createElementNS("http://www.w3.org/1999/xhtml", "span");
    const name = (file.name || file.headers.contentType.type || "Attachment").replace(
      /[\u202a-\u202e\u2066-\u2069]/g,
      "",
    );
    const size = Number.isFinite(file.size) ? formatter.formatFileSize(file.size) : "";
    chip.textContent = name + (size ? "  ·  " + size : "");
    chip.title = chip.textContent + " — Open the message to access this file";
    chip.style.cssText =
      "background:color-mix(in srgb,currentColor 8%,transparent);border:1px solid color-mix(in srgb,currentColor 17%,transparent);border-radius:5px;padding:3px 8px;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;unicode-bidi:isolate";
    bar.append(chip);
  }
  bar.scrollTop = 0;
}

function paint(node, text, terms) {
  node.replaceChildren();
  if (!terms.length) {
    node.textContent = text;
    return;
  }
  const re = new RegExp(
    terms.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
    "giu",
  );
  let offset = 0,
    count = 0;
  for (const match of text.matchAll(re)) {
    if (++count > 300) break;
    const mark = node.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml", "mark");
    mark.style.cssText = "background:#ffe287;color:#392802;border-radius:2px";
    mark.textContent = match[0];
    node.append(text.slice(offset, match.index), mark);
    offset = match.index + match[0].length;
  }
  node.append(text.slice(offset));
}

var { MailUtils } = ChromeUtils.importESModule("resource:///modules/MailUtils.sys.mjs");
const rememberPref = "extensions.search-preview-prototype.remember";
const savedPref = "extensions.search-preview-prototype.parameters";
const legacyPref = "extensions.search-preview-prototype.lastSearch";

function rememberSearch(w, pane, button, toggle) {
  const d = w.document;
  const get = (id) => d.getElementById(id);
  const all = get("checkSearchAllFolders");
  const sub = get("checkSearchSubFolders");
  const online = get("checkSearchOnline");
  const group = get("booleanAndGroup");
  const clear = get("clear-button");
  let initialFolder = w.gCurrentFolder;
  const remember = d.createXULElement("checkbox");
  remember.id = "sp-remember";
  remember.setAttribute("label", "Remember search parameters");
  remember.setAttribute(
    "tooltiptext",
    "Keep folders, filter fields, operators and preview layout. Search values always start fresh.",
  );
  remember.checked = Services.prefs.getBoolPref(rememberPref, false);
  clear.parentNode.insertBefore(remember, sub.nextSibling);

  function forget() {
    if (Services.prefs.prefHasUserValue(savedPref)) Services.prefs.clearUserPref(savedPref);
  }
  function change() {
    Services.prefs.setBoolPref(rememberPref, remember.checked);
    if (!remember.checked) forget();
  }
  function scope(folder, useAll, children, server) {
    if (folder) w.updateSearchFolderPicker(folder);
    if (all && !all.hidden) {
      all.checked = useAll;
      w.searchAllFoldersClick();
    }
    if (!sub.disabled) sub.checked = children;
    if (!online.disabled && !online.hidden) {
      online.checked = server;
      w.updateSearchLocalSystem();
    }
  }
  let clearedState;
  function reset() {
    if (!remember.checked) return;
    forget();
    scope(initialFolder, false, true, false);
    group.value = "and";
    if (!w.gSearchTerms.length) w.onMore(null);
    pane.style.height = "clamp(90px,38vh,420px)";
    button.checked = true;
    toggle();
    clearedState = snapshot();
  }
  function snapshot() {
    try {
      // Capture only the controls defining the query, never search-value.
      const rows = w.gSearchTerms.map(({ obj }) => ({
        field: obj.searchattribute.value,
        operator: obj.searchoperator.value,
        booleanAnd: !!obj.booleanAnd,
        beginsGrouping: obj.beginsGrouping,
        endsGrouping: obj.endsGrouping,
      }));
      if (!rows.length) return null;
      const state = {
        folder: w.gCurrentFolder?.URI,
        all: !!all?.checked,
        sub: sub.checked,
        online: online.checked && !online.disabled,
        match: group.value,
        rows,
        visible: button.checked,
        height: pane.hidden
          ? parseInt(pane.style.height, 10)
          : Math.round(pane.getBoundingClientRect().height),
      };
      return JSON.stringify(state);
    } catch {
      return null;
    }
  }
  function save() {
    if (!remember.checked || !Services.prefs.getBoolPref(rememberPref, false)) return;
    const data = snapshot();
    if (data && data !== clearedState && data.length < 32000)
      Services.prefs.setStringPref(savedPref, data);
    else forget();
  }
  function restore() {
    const data = Services.prefs.getStringPref(savedPref, "");
    if (!remember.checked || !data) return;
    try {
      const state = JSON.parse(data);
      const folder = state.folder && MailUtils.getExistingFolder(state.folder);
      if (!folder && !state.all) {
        forget();
        return;
      }
      if (!Array.isArray(state.rows) || !state.rows.length) {
        forget();
        return;
      }
      scope(folder, state.all, state.sub, state.online);
      w.onReset();
      group.value = state.match === "or" ? "or" : "and";
      if (w.gSearchTerms.length === 1) {
        // Thunderbird leaves one editable row after reset. Reuse it.
        for (let i = 1; i < state.rows.length; i++) w.onMore(null);
        for (const { obj } of w.gSearchTerms) obj.booleanAnd = group.value === "and";
      } else {
        // Betterbird clears all rows and supports nested groups.
        const terms = state.rows.map((row) => {
          const term = w.gFolderDisplay.view.search.session.createTerm();
          term.attrib = Ci.nsMsgSearchAttrib.Subject;
          term.op = Ci.nsMsgSearchOp.Contains;
          term.booleanAnd = row.booleanAnd;
          term.beginsGrouping = row.beginsGrouping;
          term.endsGrouping = row.endsGrouping;
          return term;
        });
        w.initializeSearchRows(w.gSearchScope, terms);
      }
      for (const [i, row] of state.rows.entries()) {
        const { obj } = w.gSearchTerms[i];
        obj.searchattribute.value = row.field;
        obj.searchoperator.value = row.operator;
      }
      if (state.height >= 65) pane.style.height = state.height + "px";
      button.checked = state.visible;
      toggle();
    } catch (error) {
      forget();
      if (!w.gSearchTerms.length) w.onMore(null);
    }
  }
  remember.addEventListener("command", change);
  clear.addEventListener("command", reset);
  w.addEventListener("unload", save, true);
  const readyTimer = w.setTimeout(() => {
    initialFolder = w.gCurrentFolder;
    restore();
  }, 0);
  return () => {
    w.clearTimeout(readyTimer);
    w.removeEventListener("unload", save, true);
    clear.removeEventListener("command", reset);
    remember.remove();
  };
}

function mount(w) {
  const d = w.document,
    tree = d.getElementById("threadTree");
  const results = d.getElementById("searchResults");
  if (!tree || !results || d.getElementById("sp-pane")) return;
  const html = (parent, id, style) => {
    const el = d.createElementNS("http://www.w3.org/1999/xhtml", "div");
    el.id = id;
    el.style.cssText = style;
    parent.append(el);
    return el;
  };
  const button = d.createXULElement("button");
  button.setAttribute("label", "Preview");
  button.setAttribute("type", "checkbox");
  button.setAttribute("tooltiptext", "Show or hide the message preview (F8)");
  button.checked = true;
  d.getElementById("saveAsVFButton").parentNode.append(button);
  const split = d.createXULElement("splitter");
  split.setAttribute("orient", "vertical");
  split.style.cssText =
    "height:5px;cursor:ns-resize;border-block:1px solid color-mix(in srgb,currentColor 18%,transparent)";
  results.after(split);
  const pane = d.createXULElement("vbox");
  pane.id = "sp-pane";
  pane.style.cssText =
    "height:clamp(90px,38vh,420px);min-height:65px;max-height:65vh;overflow:hidden";
  split.after(pane);
  const info = html(pane, "sp-info", "padding:9px 16px;flex:none");
  const title = html(
    info,
    "sp-title",
    "font-size:1.15em;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis",
  );
  const sender = html(
    info,
    "sp-from",
    "opacity:.8;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis",
  );
  const body = html(
    pane,
    "sp-body",
    "flex:1;min-height:0;padding:12px 16px;background:Field;color:FieldText;white-space:pre-wrap;overflow:auto;overflow-wrap:anywhere;line-height:1.5;user-select:text;cursor:text",
  );
  const bar = html(
    pane,
    "sp-files",
    "flex:none;max-height:70px;overflow:auto;padding:7px 16px;border-top:1px solid color-mix(in srgb,currentColor 17%,transparent);font-size:.96em",
  );
  bar.setAttribute("role", "list");
  bar.setAttribute("aria-label", "Attachments");
  body.tabIndex = 0;
  body.setAttribute("role", "region");
  body.setAttribute("aria-label", "Message preview");
  let serial = 0,
    timer;
  function refresh() {
    const token = ++serial;
    w.clearTimeout(timer);
    title.textContent = sender.textContent = body.textContent = "";
    info.hidden = true;
    bar.hidden = true;
    bar.replaceChildren();
    bar.style.display = "none";
    if (pane.hidden) return;
    let msg;
    try {
      const selected = w.gFolderDisplay.selectedMessages;
      if (selected.length === 1) msg = selected[0];
    } catch {}
    if (!msg) {
      body.textContent = "Select one message to preview it here.";
      return;
    }
    const terms = [];
    for (const t of w.gFolderDisplay.view.search.userTerms || []) {
      try {
        if (
          ![
            Ci.nsMsgSearchAttrib.Subject,
            Ci.nsMsgSearchAttrib.Body,
            Ci.nsMsgSearchAttrib.AnyText,
          ].includes(t.attrib)
        )
          continue;
        const value = t.value.str.trim();
        if (value && value.length <= 120 && terms.length < 16) terms.push(value);
      } catch {}
    }
    info.hidden = false;
    paint(title, msg.mime2DecodedSubject || "(No subject)", terms);
    sender.textContent = [
      msg.mime2DecodedAuthor,
      new Date(msg.dateInSeconds * 1000).toLocaleString(),
    ]
      .filter(Boolean)
      .join("   ·   ");
    body.textContent = "Loading…";
    timer = w.setTimeout(async () => {
      try {
        const mime = await new MsgHdrProcessor(msg).getOriginalTree();
        if (token !== serial) return;
        const { sections, files } = messageParts(mime);
        body.replaceChildren();
        for (const section of sections) {
          const block = d.createElementNS("http://www.w3.org/1999/xhtml", "div");
          block.style.cssText =
            "overflow:auto;contain:content;white-space:" +
            (section.html ? "normal" : "pre-wrap");
          if (section.html) {
            block.style.cssText +=
              ";background:white;color:#23262b;padding:6px 16px;border-radius:4px;color-scheme:light";
            formatted(block, section.text, terms);
          } else {
            paint(block, section.text.trim(), terms);
          }
          body.append(block);
        }
        if (!sections.length)
          body.textContent = "No readable text. Open the message to view it.";
        if (files.length) {
          showFiles(bar, files);
          bar.style.cssText += ";display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap";
        }
        body.scrollTop = 0;
      } catch (error) {
        if (token === serial)
          body.textContent = "Preview unavailable. Open the message to read it.";
      }
    }, 100);
  }
  function toggle() {
    pane.hidden = split.hidden = !button.checked;
    refresh();
  }
  function key(e) {
    if (e.key !== "F8" || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat) return;
    e.preventDefault();
    e.stopPropagation();
    button.checked = !button.checked;
    toggle();
  }
  tree.addEventListener("select", refresh);
  button.addEventListener("command", toggle);
  w.addEventListener("keydown", key, true);
  refresh();
  const stopRemembering = rememberSearch(w, pane, button, toggle);
  return () => {
    stopRemembering();
    ++serial;
    w.clearTimeout(timer);
    tree.removeEventListener("select", refresh);
    w.removeEventListener("keydown", key, true);
    button.removeEventListener("command", toggle);
    button.remove();
    pane.remove();
    split.remove();
  };
}

const searchDialogs = new Set([
  "chrome://messenger/content/SearchDialog.xhtml",
  "chrome://messenger/content/searchDialog.xhtml",
]);

var searchPreview = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    return {
      searchPreview: {
        start() {
          // Version 0.3 stored search text. Remove that preference on upgrade.
          if (Services.prefs.prefHasUserValue(legacyPref))
            Services.prefs.clearUserPref(legacyPref);
          const active = new Map();
          function attach(w) {
            if (
              !searchDialogs.has(w.document.documentURI) ||
              active.has(w)
            )
              return;
            const remove = mount(w);
            if (!remove) return;
            const close = () => {
              active.delete(w);
              remove();
            };
            active.set(w, close);
            w.addEventListener("unload", close, { once: true });
          }
          const pending = new Set();
          function ready(event) {
            const w = event.currentTarget;
            pending.delete(w);
            attach(w);
          }
          const observer = {
            observe(w, topic) {
              if (topic !== "domwindowopened") return;
              pending.add(w);
              w.addEventListener("load", ready, { once: true });
            },
          };
          Services.ww.registerNotification(observer);
          for (const w of Services.wm.getEnumerator(null)) attach(w);
          context.callOnClose({
            close() {
              Services.ww.unregisterNotification(observer);
              for (const w of pending) w.removeEventListener("load", ready);
              for (const [w, close] of active) {
                w.removeEventListener("unload", close);
                close();
              }
            },
          });
        },
      },
    };
  }
};
