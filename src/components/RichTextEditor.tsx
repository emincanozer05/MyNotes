"use client";

import { Icon } from "@/components/Icon";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  createOrGetTag,
  deleteTag,
  getUserTags,
  type UserTag,
} from "@/app/(app)/tagsActions";
import { addGlossaryEntry } from "@/app/(app)/glossary/actions";
import { tagHighlightBg, TAG_COLOR_SWATCHES } from "@/lib/color";
import { categoryLabel, normalizeCategory } from "@/lib/categories";
import { EXPLAIN_REQUEST_EVENT } from "@/lib/explain";
import { imageFileToDataUrl } from "@/lib/imageDataUrl";
import { translateInfoLabel } from "@/lib/translateInfo";
import { applyGroupTranslation, groupTextNodes, joinGroupText } from "@/lib/translateGroups";

type Accent = "amber" | "lime";

/** Fixed text-colour choices (no full palette) for the selection toolbar. */
const TEXT_COLORS = [
  { name: "Siyah", hex: "#111827" },
  { name: "Beyaz", hex: "#ffffff" },
  { name: "Kırmızı", hex: "#dc2626" },
  { name: "Turuncu", hex: "#ea580c" },
  { name: "Sarı", hex: "#ca8a04" },
  { name: "Yeşil", hex: "#16a34a" },
  { name: "Mavi", hex: "#2563eb" },
  { name: "Mor", hex: "#7c3aed" },
];

type SaveState = "idle" | "saving" | "saved" | "error";

/** Shared id for the marks born from one selection (see `data-tag-group`). */
function newTagGroupId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Inline styles/attributes that carry foreign formatting from the copied page.
 * They are stripped on paste so the text always lands as the note's own
 * 11pt, justified body text.
 */
const PASTE_STRIPPED_STYLES = [
  "font-size",
  "font-family",
  "line-height",
  "letter-spacing",
  "white-space",
  "text-align",
  "color",
  "background",
  "background-color",
];

/** Cleans clipboard HTML: no scripts, no foreign fonts/sizes/colours. */
function sanitizePastedHtml(html: string): string {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  tpl.content
    .querySelectorAll("script, style, meta, link, title")
    .forEach((el) => el.remove());
  tpl.content.querySelectorAll("*").forEach((node) => {
    const el = node as HTMLElement;
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      if (
        name.startsWith("on") ||
        ["class", "id", "size", "face", "color", "bgcolor", "align"].includes(name)
      ) {
        el.removeAttribute(attr.name);
      }
    }
    if (el.style) {
      for (const prop of PASTE_STRIPPED_STYLES) el.style.removeProperty(prop);
      if (!el.getAttribute("style")) el.removeAttribute("style");
    }
    // "Always 11pt" includes pasted headings — the editor's own h1/h2 CSS
    // would otherwise re-enlarge them.
    if (/^H[1-6]$/.test(el.tagName)) el.style.fontSize = "11pt";
  });
  return tpl.innerHTML;
}

/** Plain-text fallback: escape and keep the paragraph/line structure. */
function pastedTextToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
}

type FloatingUI =
  | { kind: "select"; top: number; left: number; text: string }
  | { kind: "mark"; top: number; left: number; mark: HTMLElement };

/**
 * Reusable rich-text editor (book / course / article notes).
 *
 * Content is managed imperatively (innerHTML set once on mount) so React
 * re-renders never wipe what the user typed or the images they inserted.
 * Auto-saves (debounced) while typing, on blur, and flushes on unmount.
 * Images can be selected (overlay with resize handle + preset widths +
 * explicit delete) — clicking an image never deletes it.
 */
export function RichTextEditor({
  initialHtml,
  onSave,
  onChange,
  placeholder = "Buraya yazın… Biçimlendirin, görsel ekleyin.",
  accent = "amber",
  tagCategory,
}: {
  initialHtml: string;
  onSave: (html: string) => Promise<{ error?: string | null }>;
  /** Fires on every content change (live), separate from the debounced save. */
  onChange?: (html: string) => void;
  placeholder?: string;
  accent?: Accent;
  /** Inline highlight tags are created within (and picked from) this category. */
  tagCategory?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLDivElement>(null);

  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Auto-save bookkeeping (refs so handlers always see the latest values).
  const latestHtmlRef = useRef(initialHtml);
  const lastSavedRef = useRef(initialHtml);
  const onSaveRef = useRef(onSave);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onSaveRef.current = onSave;
    onChangeRef.current = onChange;
  }, [onSave, onChange]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Image whose controls are shown (on hover) + overlay geometry.
  const selectedImg = useRef<HTMLImageElement | null>(null);
  const [box, setBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  // Hover bookkeeping: keep controls up while the pointer is over the image or
  // the overlay; hide after a short grace period so crossing the small gap
  // between them doesn't flicker. Suspended while a resize drag is in flight.
  const resizingRef = useRef(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- Text tagging (select a passage -> tag it with a colour) ---------
  const [tags, setTags] = useState<UserTag[]>([]);
  const [floating, setFloating] = useState<FloatingUI | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState(TAG_COLOR_SWATCHES[0]);
  const [tagBusy, setTagBusy] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);
  // "Sözlüğe Kaydet" status for the current selection.
  const [glossaryState, setGlossaryState] = useState<
    { kind: "idle" | "saving" | "saved" } | { kind: "error"; message: string }
  >({ kind: "idle" });
  const pendingRangeRef = useRef<Range | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Keep the floating popover fully on screen. `panelPosition` places it for
  // the slim toolbar, but the tag picker is wider — re-clamp against the
  // popover's real rendered size so it never spills past the viewport edge.
  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el || !floating) return;
    const r = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(floating.left, window.innerWidth - r.width - 8));
    const top = Math.max(8, Math.min(floating.top, window.innerHeight - r.height - 8));
    if (left !== floating.left || top !== floating.top) {
      setFloating({ ...floating, left, top });
    }
  }, [floating, pickerOpen]);

  useEffect(() => {
    void getUserTags(tagCategory).then(setTags);
  }, [tagCategory]);

  // Selections made without a mouse (touch handles, Shift+arrows) never fire
  // `mouseup`; follow `selectionchange` (debounced, ignored mid-drag) so the
  // toolbar opens for them and always reflects the current selection.
  const selectionUpRef = useRef<() => void>(() => {});
  const lastSelTextRef = useRef("");
  useEffect(() => {
    let pointerDown = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onDown = () => {
      pointerDown = true;
    };
    const onUp = () => {
      pointerDown = false;
    };
    const onChange = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!pointerDown) selectionUpRef.current();
      }, 350);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onUp, true);
    document.addEventListener("selectionchange", onChange);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onUp, true);
      document.removeEventListener("selectionchange", onChange);
    };
  }, []);

  // Close the floating tag UI on outside clicks.
  useEffect(() => {
    if (!floating) return;
    function onDocMouseDown(ev: MouseEvent) {
      if (popoverRef.current?.contains(ev.target as Node)) return;
      setFloating(null);
      setPickerOpen(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [floating]);

  const ringCls = accent === "lime" ? "ring-lime-500" : "ring-amber-500";
  const handleColor = accent === "lime" ? "#84cc16" : "#f59e0b";

  // ---- "Eng" in-place translation (language practice) --------------------
  // When open, the editor is hidden and a read-only clone of the note —
  // identical markup, styles, sizes and images, only the words translated —
  // is shown in its place. Toggling off returns to the editable original.
  const [engOpen, setEngOpen] = useState(false);
  const [engHtml, setEngHtml] = useState("");
  const [engBusy, setEngBusy] = useState(false);
  const [engErr, setEngErr] = useState<string | null>(null);
  // Which service produced the shown translation (e.g. "Gemini ile çevrildi").
  const [engInfo, setEngInfo] = useState("");
  // Monotonic id so a slow response never overwrites a newer translation.
  const engSeq = useRef(0);

  // "en" = read-only practice view; "tr" = preview that can replace the note.
  const [engTarget, setEngTarget] = useState<"en" | "tr">("en");

  const translateNow = useCallback(async (target: "en" | "tr") => {
    const root = ref.current;
    const seq = ++engSeq.current;
    if (!root) return;

    // Clone the note and collect its text nodes; translating node-by-node
    // keeps every tag (headings, colours, sizes, images) exactly in place.
    const clone = root.cloneNode(true) as HTMLElement;
    const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if ((n as Text).data.trim()) nodes.push(n as Text);
    }
    if (nodes.length === 0) {
      setEngHtml(clone.innerHTML);
      setEngBusy(false);
      setEngErr(null);
      return;
    }

    // Fragments of one sentence (pasted PDF lines) are translated together.
    const groups = groupTextNodes(nodes);

    setEngBusy(true);
    setEngErr(null);
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texts: groups.map(joinGroupText), target }),
      });
      const data = (await res.json()) as {
        translations?: string[];
        error?: string;
        provider?: string;
        fallbackReason?: string | null;
      };
      if (seq !== engSeq.current) return;
      setEngInfo(translateInfoLabel(data.provider, data.fallbackReason));
      if (!res.ok || !Array.isArray(data.translations)) {
        setEngErr(data.error ?? "Çeviri alınamadı.");
        return;
      }
      groups.forEach((group, i) => {
        const t = data.translations![i];
        if (typeof t === "string" && t.trim()) applyGroupTranslation(group, t);
      });
      setEngHtml(clone.innerHTML);
    } catch {
      if (seq === engSeq.current) setEngErr("Çeviri servisine ulaşılamadı.");
    } finally {
      if (seq === engSeq.current) setEngBusy(false);
    }
  }, []);

  function closeEng() {
    setEngOpen(false);
    setEngErr(null);
    engSeq.current++; // cancel a translation still in flight
  }

  function toggleLang(target: "en" | "tr") {
    if (engOpen && engTarget === target) {
      closeEng();
      return;
    }
    setEngTarget(target);
    setEngOpen(true);
    setEngErr(null);
    void translateNow(target);
  }

  // ---- Content persistence (imperative, mount-only) --------------------
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== initialHtml) {
      ref.current.innerHTML = initialHtml;
    }
    // Mark images already in the saved content so their layout is preserved;
    // only freshly inserted images get the default text-wrap float.
    ref.current
      ?.querySelectorAll<HTMLImageElement>("img")
      .forEach((img) => (img.dataset.init = "1"));
    latestHtmlRef.current = initialHtml;
    lastSavedRef.current = initialHtml;
    // Only on mount; later prop changes must not wipe user edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * One save at a time (the note is sent whole, so overlapping requests could
   * land out of order). A server action that throws means the request never
   * got an answer (flaky tablet/mobile link, page suspended, body too large):
   * retry a few times with backoff instead of failing on the first hiccup.
   */
  const savingRef = useRef(false);
  const saveAgainRef = useRef(false);
  const networkFailRef = useRef(false);
  const autoRetriesRef = useRef(0);

  const saveWithRetry = useCallback(async (html: string) => {
    const delays = [0, 1200, 3500];
    for (let i = 0; i < delays.length; i++) {
      if (delays[i]) await new Promise((r) => setTimeout(r, delays[i]));
      try {
        return { res: await onSaveRef.current(html), network: false };
      } catch {
        // retry
      }
    }
    return { res: null, network: true };
  }, []);

  const doSave = useCallback(async () => {
    if (savingRef.current) {
      saveAgainRef.current = true;
      return;
    }
    savingRef.current = true;
    try {
      do {
        saveAgainRef.current = false;
        const html = ref.current?.innerHTML ?? latestHtmlRef.current;
        latestHtmlRef.current = html;
        if (html === lastSavedRef.current) break;
        setSaveState("saving");
        setError(null);
        const { res, network } = await saveWithRetry(html);
        networkFailRef.current = network;
        if (network || res?.error) {
          setSaveState("error");
          setError(
            network
              ? "Bağlantı sorunu: kaydedilemedi, bağlantı düzelince otomatik yeniden denenecek."
              : (res?.error ?? "Kaydedilemedi"),
          );
          break;
        }
        autoRetriesRef.current = 0;
        lastSavedRef.current = html;
        setSaveState("saved");
        setSavedAt(new Date().toLocaleTimeString("tr-TR"));
      } while (saveAgainRef.current);
    } finally {
      savingRef.current = false;
    }
  }, [saveWithRetry]);

  // After a network failure, keep trying in the background: when the link
  // comes back, the tab becomes visible again, or every 15 s (max 8 times).
  useEffect(() => {
    if (saveState !== "error" || !networkFailRef.current) return;
    const retry = () => {
      if (autoRetriesRef.current >= 8) return;
      autoRetriesRef.current += 1;
      void doSave();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") retry();
    };
    const id = setInterval(retry, 15_000);
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [saveState, doSave]);

  const scheduleSave = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void doSave(), 900);
  }, [doSave]);

  function handleInput() {
    const html = ref.current?.innerHTML ?? "";
    latestHtmlRef.current = html;
    onChangeRef.current?.(html);
    setSaveState("saving");
    scheduleSave();
  }

  /** Replaces the note body with the previewed Turkish translation and saves. */
  function applyTranslation() {
    const root = ref.current;
    if (!root || engBusy || engErr || !engHtml.trim()) return;
    root.innerHTML = engHtml;
    root.querySelectorAll<HTMLImageElement>("img").forEach((img) => {
      img.dataset.init = "1";
    });
    handleInput();
    void doSave();
    closeEng();
  }

  // Flush the pending save when leaving (e.g. switching title tabs).
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (hideTimer.current) clearTimeout(hideTimer.current);
      if (latestHtmlRef.current !== lastSavedRef.current) {
        void Promise.resolve(onSaveRef.current(latestHtmlRef.current)).catch(() => {});
      }
    };
  }, []);

  // ---- Formatting ------------------------------------------------------
  /**
   * Formatting from the floating selection toolbar. Restores the captured
   * range first so actions that steal focus (colour pickers, link prompt)
   * still apply to the passage the user highlighted, then re-stores the
   * (possibly new) selection so several tweaks can be chained.
   */
  function execOnSelection(command: string, value?: string) {
    const sel = window.getSelection();
    const range = pendingRangeRef.current;
    if (sel && range) {
      ref.current?.focus();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    try {
      document.execCommand("styleWithCSS", false, "true");
    } catch {
      /* not all browsers support styleWithCSS */
    }
    document.execCommand(command, false, value);
    // The panel is docked in the margin, so it doesn't need to follow the
    // selection; just keep the range current for chained edits.
    const after = window.getSelection();
    if (after && after.rangeCount > 0) {
      pendingRangeRef.current = after.getRangeAt(0).cloneRange();
    }
    handleInput();
  }

  function addLinkToSelection() {
    const url = window.prompt("Bağlantı URL'si (https://…):");
    if (url) execOnSelection("createLink", url);
  }

  // Reset text colour to the default: colour the selection with a sentinel then
  // strip it, so the text inherits the theme's foreground again (instead of a
  // hard-coded colour that wouldn't adapt to light/dark).
  function clearForeColor() {
    const sel = window.getSelection();
    const range = pendingRangeRef.current;
    if (!sel || !range) return;
    ref.current?.focus();
    sel.removeAllRanges();
    sel.addRange(range);
    try {
      document.execCommand("styleWithCSS", false, "true");
    } catch {
      /* not all browsers support styleWithCSS */
    }
    document.execCommand("foreColor", false, "rgb(1, 1, 1)");
    ref.current?.querySelectorAll('[style*="rgb(1, 1, 1)"]').forEach((el) => {
      const e = el as HTMLElement;
      e.style.color = "";
      if (!e.getAttribute("style")) e.replaceWith(...e.childNodes);
    });
    const after = window.getSelection();
    if (after && after.rangeCount > 0) {
      pendingRangeRef.current = after.getRangeAt(0).cloneRange();
    }
    handleInput();
  }

  // execCommand("fontSize") only supports the 1–7 HTML scale, so we mark the
  // selection with size 7 then rewrite those <font> tags to an exact pt size.
  function replaceFontSevenWith(pt: number) {
    ref.current?.querySelectorAll('font[size="7"]').forEach((f) => {
      const span = document.createElement("span");
      span.style.fontSize = `${pt}pt`;
      while (f.firstChild) span.appendChild(f.firstChild);
      f.replaceWith(span);
    });
  }

  function applyPtSizeOnSelection(pt: number) {
    const sel = window.getSelection();
    const range = pendingRangeRef.current;
    if (sel && range) {
      ref.current?.focus();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    try {
      document.execCommand("styleWithCSS", false, "false");
    } catch {
      /* not all browsers support styleWithCSS */
    }
    document.execCommand("fontSize", false, "7");
    replaceFontSevenWith(pt);
    handleInput();
  }

  // ---- Images ----------------------------------------------------------
  const measure = useCallback(() => {
    const img = selectedImg.current;
    const container = containerRef.current;
    if (!img || !container) {
      setBox(null);
      return;
    }
    const ir = img.getBoundingClientRect();
    const cr = container.getBoundingClientRect();
    setBox({
      left: ir.left - cr.left,
      top: ir.top - cr.top,
      width: ir.width,
      height: ir.height,
    });
  }, []);

  function selectImage(img: HTMLImageElement | null) {
    selectedImg.current = img;
    if (img) measure();
    else setBox(null);
  }

  /**
   * New images default to a left float at ~45% width so the user can type
   * right beside them (text wraps) without hunting for an alignment button.
   * Already-saved images (marked data-init on mount) are left as they are.
   */
  function styleNewImages() {
    ref.current
      ?.querySelectorAll<HTMLImageElement>("img:not([data-init])")
      .forEach((img) => {
        img.dataset.init = "1";
        img.style.float = "left";
        img.style.display = "inline";
        img.style.marginRight = "1rem";
        img.style.marginTop = "0.2rem";
        img.style.marginBottom = "0.4rem";
        if (!img.style.width) img.style.width = "45%";
      });
  }

  function insertImageFromDataUrl(dataUrl: string) {
    ref.current?.focus();
    document.execCommand("insertImage", false, dataUrl);
    styleNewImages();
    handleInput();
  }

  function insertImageFromFile(file: File) {
    void imageFileToDataUrl(file).then(insertImageFromDataUrl);
  }


  function handlePaste(e: React.ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          insertImageFromFile(file);
          return;
        }
      }
    }

    // Text pasted from another page always lands as 11pt, justified body
    // text: foreign fonts/sizes/colours are stripped, structure (paragraphs,
    // lists, links, bold/italic) is kept.
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    if (!html && !text) return;
    e.preventDefault();
    const body = html ? sanitizePastedHtml(html) : pastedTextToHtml(text);
    document.execCommand(
      "insertHTML",
      false,
      `<div style="font-size:11pt;text-align:justify;">${body}</div>`,
    );
    styleNewImages();
    handleInput();
  }

  function cancelHide() {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }

  // ---- Text tagging ------------------------------------------------------
  // Dock the format toolbar in the margin beside the editor (to the right when
  // there's room, otherwise left), vertically near the selection — so it never
  // covers the text or jumps around horizontally as it did over the selection.
  function panelPosition(rect: DOMRect): { top: number; left: number } {
    const PANEL_W = 176;
    const GAP = 10;
    const cont = containerRef.current?.getBoundingClientRect();
    const vw = window.innerWidth;
    let left: number;
    if (cont && vw - cont.right >= PANEL_W + GAP) {
      left = cont.right + GAP;
    } else if (cont && cont.left >= PANEL_W + GAP) {
      left = cont.left - PANEL_W - GAP;
    } else {
      left = Math.max(8, Math.min(rect.left, vw - PANEL_W - 8));
    }
    const top = Math.max(8, Math.min(rect.top, window.innerHeight - 340));
    return { top, left };
  }

  /**
   * The current selection's text when it lies inside this editor (else null).
   * `Selection.toString()` keeps the line breaks between paragraphs/list items
   * (unlike `Range.toString()`); non-breaking spaces and runs of blank lines
   * are normalised so exactly the visible selected text is kept.
   */
  function editorSelectionText(): { text: string; range: Range } | null {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!ref.current?.contains(range.commonAncestorContainer)) return null;
    const text = sel
      .toString()
      .replace(/\u00a0/g, " ")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return text.length < 2 ? null : { text, range };
  }

  function handleSelectionUp() {
    const current = editorSelectionText();
    if (!current) return;
    const rect = current.range.getBoundingClientRect();
    pendingRangeRef.current = current.range.cloneRange();
    setPickerOpen(false);
    // A new selection gets a fresh "Sözlüğe Kaydet"; re-reporting the same
    // selection (e.g. after a format tweak) keeps the "saved" state.
    if (lastSelTextRef.current !== current.text) setGlossaryState({ kind: "idle" });
    lastSelTextRef.current = current.text;
    setFloating({ kind: "select", ...panelPosition(rect), text: current.text });
  }
  useEffect(() => {
    selectionUpRef.current = handleSelectionUp;
  });

  /**
   * Saves the selected text to the "Ne, nedir?" glossary as a definition with
   * an empty title (filled in later on /glossary). The note itself is untouched.
   */
  async function saveSelectionToGlossary() {
    if (floating?.kind !== "select" || glossaryState.kind === "saving") return;
    // Prefer the live selection: on touch screens / with the keyboard it can be
    // adjusted after the toolbar opened, so the snapshot may be stale.
    const text = editorSelectionText()?.text ?? floating.text;
    setGlossaryState({ kind: "saving" });
    try {
      const res = await addGlossaryEntry({
        definition: text,
        sourcePath: window.location.pathname,
      });
      setGlossaryState(
        res.error ? { kind: "error", message: res.error } : { kind: "saved" },
      );
    } catch {
      setGlossaryState({ kind: "error", message: "Sözlüğe kaydedilemedi." });
    }
  }

  function createMarkEl(tag: UserTag, groupId: string): HTMLElement {
    const mark = document.createElement("mark");
    mark.className = "tag-mark";
    mark.dataset.tagId = tag.id;
    mark.dataset.tagName = tag.name;
    mark.dataset.tagColor = tag.color ?? "#78716c";
    // Full tag list (a mark can carry several tags, pipe-separated).
    mark.dataset.tagNames = tag.name;
    mark.dataset.tagColors = tag.color ?? "#78716c";
    // Marks born from the same selection share a group id, so the post-it
    // board can show the whole selection as a single passage.
    mark.dataset.tagGroup = groupId;
    mark.style.backgroundColor = tagHighlightBg(tag.color);
    mark.style.color = "#fff";
    return mark;
  }

  /** Every tag carried by a mark (legacy single-tag marks included). */
  function markTagList(mark: HTMLElement): { name: string; color: string }[] {
    const names = (mark.dataset.tagNames ?? mark.dataset.tagName ?? "")
      .split("|")
      .filter(Boolean);
    const colors = (mark.dataset.tagColors ?? mark.dataset.tagColor ?? "").split("|");
    return names.map((n, i) => ({ name: n, color: colors[i] || "#78716c" }));
  }

  /** All marks born from the same selection as `mark` (its tag group). */
  function groupMarksOf(mark: HTMLElement): HTMLElement[] {
    const group = mark.dataset.tagGroup;
    if (!group || !ref.current) return [mark];
    return [
      ...ref.current.querySelectorAll<HTMLElement>(
        `mark.tag-mark[data-tag-group="${group}"]`,
      ),
    ];
  }

  /**
   * Rewrites a mark's tag list. The first tag stays the primary one — it
   * drives the highlight colour and the post-it. An empty list unwraps the
   * mark so the text is left untouched.
   */
  function setMarkTagList(
    mark: HTMLElement,
    list: { name: string; color: string }[],
  ) {
    if (list.length === 0) {
      const parent = mark.parentNode;
      if (!parent) return;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
      return;
    }
    mark.dataset.tagName = list[0].name;
    mark.dataset.tagColor = list[0].color;
    mark.dataset.tagNames = list.map((t) => t.name.replace(/\|/g, "")).join("|");
    mark.dataset.tagColors = list.map((t) => t.color).join("|");
    mark.style.backgroundColor = tagHighlightBg(list[0].color);
  }

  /** Adds `tag` to a mark (and its whole selection group), ignoring dupes. */
  function addTagToMarkGroup(mark: HTMLElement, tag: UserTag) {
    for (const m of groupMarksOf(mark)) {
      const list = markTagList(m);
      if (list.some((t) => t.name === tag.name)) continue;
      setMarkTagList(m, [...list, { name: tag.name, color: tag.color ?? "#78716c" }]);
    }
  }

  /** Removes one tag from a mark group; the last tag removes the highlight. */
  function removeTagFromMarkGroup(mark: HTMLElement, name: string) {
    for (const m of groupMarksOf(mark)) {
      setMarkTagList(m, markTagList(m).filter((t) => t.name !== name));
    }
    setFloating(null);
    setPickerOpen(false);
    handleInput();
    void doSave();
  }

  /** Closest block-level ancestor of `node` inside the editor (or the root). */
  function blockAncestor(node: Node, root: HTMLElement): Node {
    const BLOCKS = new Set([
      "P", "DIV", "LI", "UL", "OL",
      "H1", "H2", "H3", "H4",
      "BLOCKQUOTE", "TABLE", "TR", "TD", "TH", "PRE",
    ]);
    let cur: Node | null = node.parentNode;
    while (cur && cur !== root) {
      if (cur.nodeType === Node.ELEMENT_NODE && BLOCKS.has((cur as HTMLElement).tagName)) {
        return cur;
      }
      cur = cur.parentNode;
    }
    return root;
  }

  /**
   * Wraps the selection in tag `<mark>`s without disturbing the document
   * structure. A selection can span several paragraphs / list items (double- or
   * triple-click), and `extractContents` on such a range rips the `<li>`/`<p>`
   * blocks out of place — leaving empty bullets and shifted lines. Instead the
   * covered text is wrapped per block: each paragraph or list item gets its own
   * inline `<mark>`, empty lines are skipped, and text already tagged is left
   * with its existing tag.
   */
  function applyTagToSelection(tag: UserTag) {
    const range = pendingRangeRef.current;
    const root = ref.current;
    if (!range || !root) {
      setTagError("Seçim kayboldu — etiketlemek için metni yeniden seçin.");
      return;
    }

    // Trim the boundary text nodes so only the selected slice is wrapped.
    if (
      range.endContainer.nodeType === Node.TEXT_NODE &&
      range.endOffset < (range.endContainer as Text).length
    ) {
      (range.endContainer as Text).splitText(range.endOffset);
    }
    if (range.startContainer.nodeType === Node.TEXT_NODE && range.startOffset > 0) {
      const rest = (range.startContainer as Text).splitText(range.startOffset);
      range.setStart(rest, 0);
    }

    // Walk the covered, non-empty text nodes and group the consecutive ones
    // that share a block: one <mark> per paragraph / list item. Text already
    // inside a tag mark keeps its existing tag — and also splits the group, so
    // the new mark is laid around the old one instead of swallowing it.
    const scopeNode = range.commonAncestorContainer;
    const scope =
      scopeNode.nodeType === Node.TEXT_NODE ? scopeNode.parentNode ?? root : scopeNode;
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    const groups: Text[][] = [];
    const markedInSelection = new Set<HTMLElement>();
    let lastBlock: Node | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n as Text;
      if (!t.data.trim()) continue;
      const r = document.createRange();
      r.selectNodeContents(t);
      const covered =
        range.compareBoundaryPoints(Range.START_TO_START, r) <= 0 &&
        range.compareBoundaryPoints(Range.END_TO_END, r) >= 0;
      if (!covered) continue;
      const existingMark = (t.parentElement as HTMLElement | null)?.closest(
        "mark.tag-mark",
      ) as HTMLElement | null;
      if (existingMark) {
        // Text already highlighted: the new tag is ADDED to that mark, so a
        // passage can carry several tags.
        markedInSelection.add(existingMark);
        lastBlock = null;
        continue;
      }
      const block = blockAncestor(t, root);
      if (block !== lastBlock) {
        groups.push([]);
        lastBlock = block;
      }
      groups[groups.length - 1].push(t);
    }

    const groupId = newTagGroupId();
    for (const group of groups) {
      const r = document.createRange();
      r.setStartBefore(group[0]);
      r.setEndAfter(group[group.length - 1]);
      const mark = createMarkEl(tag, groupId);
      mark.appendChild(r.extractContents());
      r.insertNode(mark);
    }
    for (const m of markedInSelection) addTagToMarkGroup(m, tag);

    window.getSelection()?.removeAllRanges();
    pendingRangeRef.current = null;
    setFloating(null);
    setPickerOpen(false);
    handleInput();
    // Save right away instead of waiting for the debounce, so the tag (and
    // the post-it colour it drives) is persisted as soon as it's applied.
    void doSave();
  }

  /**
   * Applies a picked/created tag to the current target: the clicked mark
   * (adding a second, third… tag to it) or the pending text selection.
   */
  function applyTag(tag: UserTag) {
    if (floating?.kind === "mark") {
      addTagToMarkGroup(floating.mark, tag);
      setFloating(null);
      setPickerOpen(false);
      handleInput();
      void doSave();
      return;
    }
    applyTagToSelection(tag);
  }

  async function handleCreateTag() {
    const name = newTagName.trim();
    if (!name || tagBusy) return;
    setTagBusy(true);
    setTagError(null);
    try {
      const res = await createOrGetTag(name, newTagColor, tagCategory);
      if (!res.tag) {
        setTagError(res.error ?? "Etiket oluşturulamadı.");
        return;
      }
      const created = res.tag;
      setTags((prev) =>
        prev.some((t) => t.id === created.id)
          ? prev
          : [...prev, created].sort((a, b) => a.name.localeCompare(b.name, "tr")),
      );
      setNewTagName("");
      applyTag(created);
    } catch {
      setTagError("Etiket kaydedilemedi — bağlantıyı kontrol edin.");
    } finally {
      setTagBusy(false);
    }
  }

  async function handleDeleteTag(tagId: string) {
    if (!window.confirm("Bu etiket tamamen silinsin mi? Tüm notlardan kaldırılır.")) return;
    await deleteTag(tagId);
    setTags((prev) => prev.filter((t) => t.id !== tagId));
  }

  /**
   * "Vurguyu kaldır": strips highlights from the current selection — both the
   * coloured tag `<mark>`s intersecting it and any manual (highlighter) background
   * colour. Tag marks are unwrapped in place so the text itself is untouched.
   */
  function removeHighlightFromSelection() {
    const range = pendingRangeRef.current;
    const root = ref.current;
    if (!range || !root) return;

    root.querySelectorAll<HTMLElement>("mark.tag-mark").forEach((m) => {
      if (!range.intersectsNode(m)) return;
      const parent = m.parentNode;
      if (!parent) return;
      while (m.firstChild) parent.insertBefore(m.firstChild, m);
      parent.removeChild(m);
    });

    // Clear manual background colour with the same sentinel trick as
    // `clearForeColor`: paint the selection, then strip the sentinel spans.
    const sel = window.getSelection();
    if (sel) {
      ref.current?.focus();
      sel.removeAllRanges();
      sel.addRange(range);
      try {
        document.execCommand("styleWithCSS", false, "true");
      } catch {
        /* not all browsers support styleWithCSS */
      }
      document.execCommand("hiliteColor", false, "rgb(2, 2, 2)");
      root.querySelectorAll('[style*="rgb(2, 2, 2)"]').forEach((el) => {
        const e = el as HTMLElement;
        e.style.backgroundColor = "";
        if (!e.getAttribute("style")) e.replaceWith(...e.childNodes);
      });
      sel.removeAllRanges();
    }

    pendingRangeRef.current = null;
    setFloating(null);
    setPickerOpen(false);
    handleInput();
    void doSave();
  }

  function removeMark(mark: HTMLElement) {
    // Unwrap the whole selection group so a multi-paragraph highlight doesn't
    // leave orphaned marks behind.
    for (const m of groupMarksOf(mark)) {
      const parent = m.parentNode;
      if (!parent) continue;
      while (m.firstChild) parent.insertBefore(m.firstChild, m);
      parent.removeChild(m);
    }
    setFloating(null);
    handleInput();
    void doSave();
  }

  function scheduleHide() {
    cancelHide();
    hideTimer.current = setTimeout(() => selectImage(null), 160);
  }

  // Show the resize/align controls when the pointer is over an image (or over
  // the controls themselves); hide them otherwise. Replaces click-to-select.
  function handleEditorHover(e: React.MouseEvent) {
    if (resizingRef.current) return;
    const t = e.target as HTMLElement;
    if (t.tagName === "IMG") {
      cancelHide();
      if (selectedImg.current !== (t as HTMLImageElement)) {
        selectImage(t as HTMLImageElement);
      }
      return;
    }
    if (t.closest?.("[data-img-overlay]")) {
      cancelHide();
      return;
    }
    if (selectedImg.current) scheduleHide();
  }

  function deleteSelectedImage() {
    const img = selectedImg.current;
    if (!img) return;
    img.remove();
    selectImage(null);
    handleInput();
  }

  // Left/right float so surrounding text wraps beside the image; center is a
  // plain centred block (no wrapping).
  function setImageAlign(align: "left" | "center" | "right") {
    const img = selectedImg.current;
    if (!img) return;
    if (align === "center") {
      img.style.float = "none";
      img.style.display = "block";
      img.style.marginLeft = "auto";
      img.style.marginRight = "auto";
      img.style.marginTop = "0.5rem";
      img.style.marginBottom = "0.5rem";
    } else {
      img.style.float = align;
      img.style.display = "inline";
      img.style.marginLeft = align === "right" ? "1rem" : "0";
      img.style.marginRight = align === "left" ? "1rem" : "0";
      img.style.marginTop = "0.2rem";
      img.style.marginBottom = "0.4rem";
    }
    measure();
    handleInput();
  }

  // Drag an edge/corner handle to resize the selected image (Notion-style).
  // `anchor` is the fixed side: dragging the right/corner handle grows the
  // width with the cursor; the left handle grows it the opposite way.
  function startResize(e: React.PointerEvent, anchor: "left" | "right") {
    e.preventDefault();
    e.stopPropagation();
    const img = selectedImg.current;
    const container = containerRef.current;
    if (!img || !container) return;
    const startX = e.clientX;
    const startWidth = img.getBoundingClientRect().width;
    const maxWidth = ref.current?.clientWidth ?? container.clientWidth;
    const dir = anchor === "left" ? -1 : 1;
    resizingRef.current = true;
    cancelHide();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);

    function onMove(ev: PointerEvent) {
      const delta = (ev.clientX - startX) * dir;
      const next = Math.max(48, Math.min(maxWidth, startWidth + delta));
      img!.style.width = `${Math.round(next)}px`;
      img!.style.height = "auto";
      measure();
    }
    function onUp() {
      (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      resizingRef.current = false;
      handleInput();
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function setImageWidthPct(pct: number) {
    const img = selectedImg.current;
    if (!img) return;
    img.style.width = `${pct}%`;
    img.style.height = "auto";
    measure();
    handleInput();
  }

  // Keep the overlay aligned while the editor scrolls or the window resizes.
  useEffect(() => {
    if (!box) return;
    const onScrollResize = () => measure();
    window.addEventListener("resize", onScrollResize);
    // Capture phase: catches the window and any inner scroll container.
    window.addEventListener("scroll", onScrollResize, { passive: true, capture: true });
    return () => {
      window.removeEventListener("resize", onScrollResize);
      window.removeEventListener("scroll", onScrollResize, { capture: true });
    };
  }, [box, measure]);

  const statusEl =
    saveState === "saving" ? (
      <span className="text-xs text-stone-400">Kaydediliyor…</span>
    ) : saveState === "error" ? (
      <span className="text-xs text-rose-600 dark:text-rose-400">
        {error ?? "Kaydedilemedi"}
      </span>
    ) : saveState === "saved" && savedAt ? (
      <span className="text-xs text-emerald-600 dark:text-emerald-400">
        <Icon name="check" strokeWidth={2.4} /> Otomatik kaydedildi · {savedAt}
      </span>
    ) : (
      <span className="text-xs text-stone-400">Değişiklikler otomatik kaydedilir</span>
    );

  return (
    <div className="glass-card rounded-2xl p-4">
      {/* Top-right: in-place English translation toggle (language practice) */}
      <div className="flex items-center justify-end gap-2">
        {engOpen && (
          <span className="text-[11px] text-stone-400">
            {engBusy
              ? "Çevriliyor…"
              : engErr ??
                ((engTarget === "tr"
                  ? "Türkçe önizleme — kaydedene kadar not değişmez"
                  : "İngilizce görünüm — düzenlemek için kapat") +
                  (engInfo ? ` · ${engInfo}` : ""))}
          </span>
        )}
        {engOpen && engTarget === "tr" && (
          <>
            <button
              type="button"
              onClick={applyTranslation}
              disabled={engBusy || Boolean(engErr)}
              title="Notun içeriğini bu Türkçe çeviriyle değiştir"
              className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-40"
            >
              <Icon name="check" strokeWidth={2.4} /> Türkçeyi kaydet
            </button>
            <button
              type="button"
              onClick={closeEng}
              className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-500/10"
            >
              Vazgeç
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => toggleLang("tr")}
          title="İngilizce metni Türkçeye çevir, önizle ve onaylarsan notu Türkçe olarak kaydet"
          className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
            engOpen && engTarget === "tr"
              ? "border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300"
              : "border-[var(--border)] text-stone-500 hover:bg-stone-500/10"
          }`}
        >
          <Icon name="languages" /> Türkçeye çevir
        </button>
        <button
          type="button"
          onClick={() => toggleLang("en")}
          title="Metni aynı yerleşimle İngilizce göster (dil pratiği)"
          className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
            engOpen && engTarget === "en"
              ? "border-sky-500/50 bg-sky-500/10 text-sky-700 dark:text-sky-300"
              : "border-[var(--border)] text-stone-500 hover:bg-stone-500/10"
          }`}
        >
          <Icon name="languages" /> Eng{" "}
          <Icon name={engOpen && engTarget === "en" ? "chevron-up" : "chevron-down"} />
        </button>
      </div>

      {/* Editable area + resize overlay */}
      <div
        ref={containerRef}
        className="relative"
        onMouseMove={handleEditorHover}
        onMouseUp={handleSelectionUp}
        onMouseLeave={() => {
          if (!resizingRef.current) scheduleHide();
        }}
      >
        <div
          ref={ref}
          data-explain-inline
          contentEditable
          suppressContentEditableWarning
          data-placeholder={placeholder}
          onInput={handleInput}
          onBlur={() => void doSave()}
          onPaste={handlePaste}
          onClick={(e) => {
            // Click never deletes; it just keeps controls up for the image.
            const t = e.target as HTMLElement;
            if (t.tagName === "IMG") {
              e.preventDefault();
              cancelHide();
              selectImage(t as HTMLImageElement);
              return;
            }
            const mark = t.closest?.(".tag-mark") as HTMLElement | null;
            if (mark) {
              e.preventDefault();
              const rect = mark.getBoundingClientRect();
              setPickerOpen(false);
              setFloating({ kind: "mark", top: rect.top - 42, left: rect.left, mark });
            }
          }}
          className={`rte mt-3 rounded-lg text-[11pt] focus:outline-none ${
            engOpen ? "hidden" : ""
          }`}
        />

        {/* In-place English view: same markup and styles, words translated. */}
        {engOpen && (
          <div
            className={`rte mt-3 rounded-lg text-[11pt] ${engBusy ? "opacity-60" : ""}`}
            // Keep the editor's image/tag tooling out of the read-only view.
            onMouseMove={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            dangerouslySetInnerHTML={{ __html: engHtml }}
          />
        )}

        {box && (
          <div data-img-overlay>
            {/* selection frame */}
            <div
              className={`pointer-events-none absolute rounded ring-2 ${ringCls}`}
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            />
            {/* toolbar above image: align + preset widths + delete */}
            <div
              className="absolute z-10 flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 shadow-md"
              style={{ left: box.left, top: Math.max(0, box.top - 34) }}
              onMouseDown={(e) => e.preventDefault()}
            >
              {(
                [
                  { a: "left", icon: "align-left", title: "Sola yasla — metin sağdan sarar" },
                  { a: "center", icon: "align-center", title: "Ortala (metin sarmaz)" },
                  { a: "right", icon: "align-right", title: "Sağa yasla — metin soldan sarar" },
                ] as const
              ).map(({ a, icon, title }) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setImageAlign(a)}
                  title={title}
                  className="flex rounded px-1 py-0.5 text-xs text-stone-500 hover:bg-stone-500/15"
                >
                  <Icon name={icon} className="h-3.5 w-3.5" />
                </button>
              ))}
              <span className="mx-0.5 h-3 w-px bg-[var(--border)]" />
              {[25, 50, 75, 100].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setImageWidthPct(p)}
                  className="rounded px-1.5 text-[10px] font-bold text-stone-500 hover:bg-stone-500/15"
                >
                  {p}%
                </button>
              ))}
              <span className="mx-0.5 h-3 w-px bg-[var(--border)]" />
              <button
                type="button"
                onClick={deleteSelectedImage}
                title="Görseli sil"
                className="flex rounded px-1 py-0.5 text-[11px] text-stone-500 hover:bg-rose-500/15 hover:text-rose-600"
              >
                <Icon name="trash" className="h-3.5 w-3.5" />
              </button>
            </div>
            {/* left edge handle */}
            <div
              onPointerDown={(e) => startResize(e, "left")}
              title="Kenardan sürükleyerek boyutlandır"
              className="absolute z-10 flex h-9 w-3 cursor-ew-resize items-center justify-center"
              style={{ left: box.left - 6, top: box.top + box.height / 2 - 18 }}
            >
              <span
                className="h-8 w-1.5 rounded-full border border-white shadow"
                style={{ background: handleColor }}
              />
            </div>
            {/* right edge handle */}
            <div
              onPointerDown={(e) => startResize(e, "right")}
              title="Kenardan sürükleyerek boyutlandır"
              className="absolute z-10 flex h-9 w-3 cursor-ew-resize items-center justify-center"
              style={{ left: box.left + box.width - 6, top: box.top + box.height / 2 - 18 }}
            >
              <span
                className="h-8 w-1.5 rounded-full border border-white shadow"
                style={{ background: handleColor }}
              />
            </div>
            {/* corner handle (bottom-right, diagonal) */}
            <div
              onPointerDown={(e) => startResize(e, "right")}
              className="absolute z-10 h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white shadow"
              style={{
                left: box.left + box.width - 7,
                top: box.top + box.height - 7,
                background: handleColor,
              }}
            />
          </div>
        )}
      </div>

      {floating && (
        <div
          ref={popoverRef}
          style={{ position: "fixed", top: floating.top, left: floating.left, zIndex: 50 }}
        >
          {floating.kind === "mark" && !pickerOpen ? (
            <div className="flex max-w-[calc(100vw-16px)] flex-wrap items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-1 shadow-lg">
              {markTagList(floating.mark).map((t) => (
                <span
                  key={t.name}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold text-white"
                  style={{ background: t.color }}
                >
                  {t.name}
                  <button
                    type="button"
                    onClick={() => removeTagFromMarkGroup(floating.mark, t.name)}
                    title={`${t.name} etiketini bu vurgudan kaldır`}
                    className="rounded-full text-white/70 hover:text-white"
                  >
                    ×
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => {
                  setTagError(null);
                  setPickerOpen(true);
                }}
                title="Bu vurguya etiket ekle"
                className="rounded-full border border-[var(--border)] px-2 py-0.5 text-xs font-semibold text-stone-500 hover:bg-stone-500/10"
              >
                + Etiket
              </button>
              <button
                type="button"
                onClick={() => removeMark(floating.mark)}
                title="Vurguyu tamamen kaldır"
                className="flex rounded-full px-1.5 py-0.5 text-xs text-stone-500 hover:bg-rose-500/15 hover:text-rose-600"
              >
                <Icon name="trash" className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : !pickerOpen ? (
            <div className="flex w-44 flex-wrap items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-xl">
              {(
                [
                  { cmd: "bold", label: <b>B</b>, title: "Kalın" },
                  { cmd: "italic", label: <i>I</i>, title: "İtalik" },
                  { cmd: "underline", label: <u>U</u>, title: "Altı çizili" },
                  { cmd: "strikeThrough", label: <s>S</s>, title: "Üstü çizili" },
                ] as const
              ).map((b) => (
                <button
                  key={b.cmd}
                  type="button"
                  title={b.title}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execOnSelection(b.cmd)}
                  className="flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-sm hover:bg-stone-500/15"
                >
                  {b.label}
                </button>
              ))}

              <span className="my-0.5 h-px w-full bg-[var(--border)]" />

              {(
                [
                  { pt: 8, cls: "text-[10px]" },
                  { pt: 11, cls: "text-xs" },
                  { pt: 14, cls: "text-sm" },
                  { pt: 16, cls: "text-base" },
                  { pt: 18, cls: "text-lg" },
                ] as const
              ).map((s) => (
                <button
                  key={s.pt}
                  type="button"
                  title={`Boyut: ${s.pt}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyPtSizeOnSelection(s.pt)}
                  className={`flex h-7 min-w-6 items-center justify-center rounded px-1 font-semibold leading-none hover:bg-stone-500/15 ${s.cls}`}
                >
                  {s.pt}
                </button>
              ))}

              <span className="my-0.5 h-px w-full bg-[var(--border)]" />

              {(
                [
                  { cmd: "formatBlock", arg: "BLOCKQUOTE", key: "quote", label: <Icon name="quote" className="h-3.5 w-3.5" />, title: "Alıntı" },
                  { cmd: "insertUnorderedList", key: "ul", label: "•", title: "Madde listesi" },
                  { cmd: "insertOrderedList", key: "ol", label: "1.", title: "Numaralı liste" },
                ] as const
              ).map((b) => (
                <button
                  key={b.key}
                  type="button"
                  title={b.title}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execOnSelection(b.cmd, "arg" in b ? b.arg : undefined)}
                  className="flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-sm hover:bg-stone-500/15"
                >
                  {b.label}
                </button>
              ))}

              <span className="my-0.5 h-px w-full bg-[var(--border)]" />

              {(
                [
                  { cmd: "justifyLeft", icon: "align-left", title: "Sola yasla" },
                  { cmd: "justifyRight", icon: "align-right", title: "Sağa yasla" },
                  { cmd: "justifyFull", icon: "align-justify", title: "İki yana yasla" },
                ] as const
              ).map((a) => (
                <button
                  key={a.cmd}
                  type="button"
                  title={a.title}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execOnSelection(a.cmd)}
                  className="flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-sm hover:bg-stone-500/15"
                >
                  <Icon name={a.icon} className="h-4 w-4" />
                </button>
              ))}

              <span className="my-0.5 h-px w-full bg-[var(--border)]" />

              {TEXT_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={`Yazı rengi: ${c.name}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => execOnSelection("foreColor", c.hex)}
                  className="h-5 w-5 shrink-0 rounded-full border border-black/20"
                  style={{ background: c.hex }}
                />
              ))}
              <button
                type="button"
                title="Rengi kaldır (varsayılan)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={clearForeColor}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-black/20 text-[11px] leading-none text-stone-500 hover:bg-stone-500/15"
              >
                <Icon name="ban" className="h-3.5 w-3.5" />
              </button>

              <label
                title="Vurgu (fon) rengi"
                className="flex h-7 cursor-pointer items-center gap-0.5 rounded px-1 hover:bg-stone-500/15"
              >
                <Icon name="highlighter" className="h-4 w-4" />
                <input
                  type="color"
                  onChange={(e) => execOnSelection("hiliteColor", e.target.value)}
                  className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
                />
              </label>
              <button
                type="button"
                title="Seçimdeki etiket ve fon vurgularını kaldır"
                onMouseDown={(e) => e.preventDefault()}
                onClick={removeHighlightFromSelection}
                className="w-full rounded border border-[var(--border)] px-1.5 py-1 text-[11px] font-medium text-stone-500 hover:bg-rose-500/10 hover:text-rose-600"
              >
                <Icon name="x" /> Vurguyu kaldır
              </button>

              <span className="my-0.5 h-px w-full bg-[var(--border)]" />

              <button
                type="button"
                title="Bağlantı ekle"
                onMouseDown={(e) => e.preventDefault()}
                onClick={addLinkToSelection}
                className="flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-sm hover:bg-stone-500/15"
              >
                <Icon name="link" className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Etiket ekle"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setTagError(null);
                  setPickerOpen(true);
                }}
                className="flex h-7 items-center justify-center gap-1 rounded bg-stone-900 px-2 text-xs font-semibold text-white hover:opacity-90 dark:bg-stone-100 dark:text-stone-900"
              >
                <Icon name="tag" className="h-3.5 w-3.5" />
              </button>

              <span className="my-0.5 h-px w-full bg-[var(--border)]" />

              <button
                type="button"
                title="Seçili metni yapay zekâ ile açıkla"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => window.dispatchEvent(new Event(EXPLAIN_REQUEST_EVENT))}
                className="w-full rounded bg-blue-600 px-1.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-blue-700"
              >
                Açıkla
              </button>
              <button
                type="button"
                title="Seçili metni “Ne, nedir?” sözlüğüne kaydet (başlığı sonradan eklenebilir)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={saveSelectionToGlossary}
                disabled={glossaryState.kind === "saving" || glossaryState.kind === "saved"}
                className={`w-full rounded px-1.5 py-1 text-[11px] font-semibold transition-colors ${
                  glossaryState.kind === "saved"
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                    : "bg-amber-400 text-stone-900 hover:bg-amber-300"
                }`}
              >
                {glossaryState.kind === "saving"
                  ? "Kaydediliyor…"
                  : glossaryState.kind === "saved"
                    ? (
                      <>
                        <Icon name="check" strokeWidth={2.4} /> Sözlüğe kaydedildi
                      </>
                    )
                    : (
                      <>
                        <Icon name="book" /> Sözlüğe Kaydet
                      </>
                    )}
              </button>
              {glossaryState.kind === "error" && (
                <p className="w-full text-[11px] leading-snug text-rose-600">
                  {glossaryState.message}
                </p>
              )}
            </div>
          ) : (
            <div className="w-64 max-w-[calc(100vw-16px)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-xl">
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-stone-400">
                {categoryLabel(normalizeCategory(tagCategory))} etiketleri
              </p>
              {tags.length > 0 && (
                <div className="mb-2 flex max-h-32 flex-wrap gap-2 overflow-y-auto pt-1.5 pr-1.5">
                  {tags.map((t) => (
                    <span key={t.id} className="relative inline-flex">
                      <button
                        type="button"
                        onClick={() => applyTag(t)}
                        className="rounded-full px-2 py-0.5 text-xs font-medium text-white shadow-sm"
                        style={{ background: t.color ?? "#78716c" }}
                      >
                        {t.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteTag(t.id)}
                        title="Etiketi sil"
                        aria-label={`${t.name} etiketini sil`}
                        className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full border border-[var(--surface)] bg-stone-500 text-[9px] leading-none text-white hover:bg-rose-600"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="mb-1.5 flex flex-wrap gap-1 border-t border-[var(--border)] pt-2">
                {TAG_COLOR_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={c}
                    onClick={() => setNewTagColor(c)}
                    className={`h-5 w-5 rounded-full ${newTagColor === c ? "ring-2 ring-offset-1 ring-stone-500" : ""}`}
                    style={{ background: c }}
                  />
                ))}
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={newTagColor}
                    onChange={(e) => setNewTagColor(e.target.value)}
                    className="h-7 w-7 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                    title="Özel renk"
                  />
                  <input
                    value={newTagName}
                    onChange={(e) => setNewTagName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleCreateTag();
                      }
                    }}
                    placeholder="Yeni etiket adı…"
                    className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-transparent px-2 py-1 text-xs outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                {/* Full-width row so the button is never clipped off the
                    popover's right edge near the screen border. */}
                <button
                  type="button"
                  disabled={tagBusy}
                  onClick={() => void handleCreateTag()}
                  className="w-full rounded-md bg-stone-900 dark:bg-stone-100 px-2 py-1.5 text-xs font-semibold text-white disabled:opacity-60 dark:text-stone-900"
                >
                  {tagBusy ? "Oluşturuluyor…" : "Etiket oluştur"}
                </button>
                {tagError && (
                  <p className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                    {tagError}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-3 flex items-center gap-3 border-t border-[var(--border)] pt-3">
        {statusEl}
      </div>
    </div>
  );
}
