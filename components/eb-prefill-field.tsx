"use client";

import * as React from "react";
import { Check, ExternalLink, Loader2, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/form-controls";

interface EbDetails {
  id: number;
  runSize?: number;
  widthIn?: number;
  heightIn?: number;
  technique?: string;
  valueUsd?: number;
}

/**
 * Link a poster to its Expresso Beans record with the collector's own
 * browser doing the EB visits (EB bot-blocks server fetches — see
 * docs/eb-probe.md):
 *  1. "Find on EB" opens EB's search in a new tab, prefilled from the
 *     form's title + year (setlist-wizard feel, human fetching).
 *  2. They paste the item URL back — that records the EB id + credit
 *     link, and we attempt ONE polite server read for the facts.
 *  3. If EB blocks that read, a paste box appears: they select-all/copy
 *     the EB page and we parse the pasted text instead — no fetch.
 * Parsed facts (edition size, dimensions, technique, market value) fill
 * the surrounding form's EMPTY inputs only.
 */
export function EbPrefillField() {
  const [url, setUrl] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [pageText, setPageText] = React.useState("");
  const [showPaste, setShowPaste] = React.useState(false);
  const [ebId, setEbId] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [ok, setOk] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);

  function formValue(name: string): string {
    const form = rootRef.current?.closest("form");
    const el = form?.elements.namedItem(name);
    return el instanceof HTMLInputElement ? el.value.trim() : "";
  }

  function openEbSearch() {
    let q = query.trim();
    if (!q) {
      q = [formValue("title"), formValue("year")].filter(Boolean).join(" ");
      if (q) setQuery(q);
    }
    const params = new URLSearchParams({ text: q, class: "0" });
    window.open(
      `https://expressobeans.com/public/search.php?${params}`,
      "_blank",
      "noopener,noreferrer",
    );
    setMessage(
      "EB search opened in a new tab — find your print, copy its URL, and paste it here.",
    );
    setOk(false);
  }

  async function lookup(withPageText?: string) {
    if (!url.trim()) return;
    setBusy(true);
    setMessage(null);
    setOk(false);
    try {
      const res = await fetch("/api/eb-lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          withPageText ? { url, pageText: withPageText } : { url },
        ),
      });
      const data = (await res.json()) as {
        details: EbDetails | null;
        id?: number;
        blocked?: boolean;
        error?: string;
      };

      if (!data.details) {
        // Bad link → plain error. Good link but blocked read → record the
        // id anyway and ask for the page text.
        if (data.blocked && data.id) {
          setEbId(data.id);
          setShowPaste(true);
        }
        setMessage(data.error ?? "Couldn't read that page.");
        return;
      }

      // Fill sibling fields by name — empty ones only.
      const form = rootRef.current?.closest("form");
      const filled: string[] = [];
      const fill = (name: string, value: string | number | undefined, label: string) => {
        if (value === undefined || value === null || value === "") return;
        const el = form?.elements.namedItem(name);
        if (
          (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
          el.value.trim() === ""
        ) {
          el.value = String(value);
          filled.push(label);
        }
      };
      fill("runSize", data.details.runSize, "edition size");
      fill("widthIn", data.details.widthIn, "width");
      fill("heightIn", data.details.heightIn, "height");
      fill("technique", data.details.technique, "technique");
      fill("value", data.details.valueUsd, "market value");

      setEbId(data.details.id);
      setOk(true);
      if (filled.length > 0) {
        setShowPaste(false);
        setMessage(
          `Linked EB #${data.details.id} — filled in ${filled.join(", ")}. Double-check before saving.`,
        );
      } else {
        setShowPaste(true);
        setMessage(
          `Linked EB #${data.details.id}, but no edition/value details were readable — try pasting the page text below.`,
        );
      }
    } catch {
      setMessage("Something went wrong — try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={rootRef} className="space-y-1.5">
      {ebId ? <input type="hidden" name="expressoBeansId" value={ebId} /> : null}
      <div className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              openEbSearch();
            }
          }}
          placeholder="Band, venue, year…"
          className={inputClass}
        />
        <Button type="button" variant="secondary" onClick={openEbSearch}>
          <ExternalLink />
          Find on EB
        </Button>
      </div>
      <div className="flex gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void lookup();
            }
          }}
          placeholder="Paste the item URL: expressobeans.com/art/… or /detail.php/…"
          autoCapitalize="none"
          spellCheck={false}
          className={inputClass}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !url.trim()}
          onClick={() => void lookup()}
        >
          {busy ? <Loader2 className="animate-spin" /> : ok ? <Check /> : <Sparkles />}
          {busy ? "Reading…" : "Fill details"}
        </Button>
      </div>
      {showPaste ? (
        <div className="space-y-1.5 rounded-lg border border-dashed border-border p-2">
          <p className="text-xs text-muted-foreground">
            On the EB item page: select all (Ctrl/Cmd-A), copy, and paste here —
            we&apos;ll read the edition details and value from your paste.
          </p>
          <textarea
            value={pageText}
            onChange={(e) => setPageText(e.target.value)}
            rows={3}
            placeholder="Paste the EB page here…"
            className="w-full rounded-lg border border-border bg-secondary px-3 py-2 text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy || pageText.trim().length < 40}
            onClick={() => void lookup(pageText)}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
            Read pasted page
          </Button>
        </div>
      ) : null}
      {message ? (
        <p className={`text-xs ${ok ? "text-emerald-300" : "text-amber-300"}`}>
          {message}
        </p>
      ) : null}
    </div>
  );
}
