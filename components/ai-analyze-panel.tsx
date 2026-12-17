"use client";

import * as React from "react";
import { AlertTriangle, Check, Loader2, ScanSearch } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { PosterAnalysis, ExtractedField } from "@/lib/ai";

interface AnalyzeResponse {
  configured?: boolean;
  analysis?: PosterAnalysis;
  matches?: {
    shows: Array<{ id: string; label: string; venueName: string; date: string }>;
    designs: Array<{ id: string; title: string; designer: string }>;
  };
  duplicates?: Array<{ id: string; title: string; reason: string }>;
  usage?: { estimatedCostCents: number };
  error?: string;
}

/**
 * "Read this poster" — the AI cataloging review panel. Analysis only
 * ever PREFILLS: every field shows its provenance (printed on the
 * poster vs. inferred) and confidence, and nothing touches the form
 * until the collector taps Apply. Database matches and duplicate
 * warnings are labeled separately — they come from Concert Collect's
 * records, not the model.
 */
export function AiAnalyzePanel({ enabled }: { enabled: boolean }) {
  const [busy, setBusy] = React.useState(false);
  const [data, setData] = React.useState<AnalyzeResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [applied, setApplied] = React.useState<Set<string>>(new Set());
  const rootRef = React.useRef<HTMLDivElement>(null);

  if (!enabled) return null;

  const form = () => rootRef.current?.closest("form");

  function formValue(name: string): string {
    const el = form()?.elements.namedItem(name);
    return el instanceof HTMLInputElement ? el.value.trim() : "";
  }

  function setField(name: string, value: string): boolean {
    const el = form()?.elements.namedItem(name);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      el.value = value;
      return true;
    }
    return false;
  }

  async function analyze() {
    const imageUrl = formValue("imageUrls");
    if (!imageUrl) {
      setError("Upload the poster photo first — analysis reads the upload.");
      return;
    }
    setBusy(true);
    setError(null);
    setData(null);
    setApplied(new Set());
    try {
      const res = await fetch("/api/ai-analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl, imageHash: formValue("imageHash") }),
      });
      const payload = (await res.json()) as AnalyzeResponse;
      if (!res.ok || !payload.analysis) {
        setError(payload.error ?? "Analysis failed — the manual form still works.");
        return;
      }
      setData(payload);
    } catch {
      setError("Couldn't reach the analyzer — the manual form still works.");
    } finally {
      setBusy(false);
    }
  }

  const chip = (field: ExtractedField) => (
    <span
      className={`ml-2 rounded-full border px-1.5 py-0.5 text-[10px] uppercase tracking-wide ${
        field.source === "image_text"
          ? "border-emerald-400/40 text-emerald-300"
          : "border-amber-400/40 text-amber-300"
      }`}
      title={field.evidence ? `Printed: “${field.evidence}”` : undefined}
    >
      {field.source === "image_text" ? "on the poster" : "inferred"} ·{" "}
      {field.confidence}
    </span>
  );

  const applyRow = (
    key: string,
    label: string,
    field: ExtractedField | null,
    targets: Array<[string, string]>,
  ) => {
    if (!field) return null;
    const done = applied.has(key);
    return (
      <li key={key} className="flex flex-wrap items-center gap-2 py-1.5">
        <span className="w-28 shrink-0 text-xs text-muted-foreground">
          {label}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm">
          {field.value}
          {chip(field)}
        </span>
        <Button
          type="button"
          size="sm"
          variant={done ? "secondary" : "outline"}
          className="h-7 text-xs"
          onClick={() => {
            let any = false;
            for (const [name, value] of targets) {
              if (setField(name, value)) any = true;
            }
            if (any) setApplied((prev) => new Set(prev).add(key));
          }}
        >
          {done ? <Check /> : null}
          {done ? "Applied" : "Apply"}
        </Button>
      </li>
    );
  };

  const a = data?.analysis;
  const primary = a?.performers.find((p) => p.role === "headliner") ?? a?.performers[0];
  const suggestedTitle = primary
    ? [primary.value, a?.venue?.value, a?.year?.value].filter(Boolean).join(" — ")
    : null;

  return (
    <div
      ref={rootRef}
      className="rounded-lg border border-dashed border-border px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">Read this poster</p>
          <p className="text-xs text-muted-foreground">
            AI reads the uploaded photo and suggests fields — you review
            every one before anything is saved.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => void analyze()}
        >
          {busy ? <Loader2 className="animate-spin" /> : <ScanSearch />}
          {busy ? "Reading…" : "Analyze"}
        </Button>
      </div>
      {error ? <p className="mt-2 text-xs text-amber-300">{error}</p> : null}

      {data?.duplicates && data.duplicates.length > 0 ? (
        <div className="mt-3 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-medium text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5" />
            Possibly already cataloged — check before adding a duplicate:
          </p>
          <ul className="mt-1 space-y-0.5 text-xs">
            {data.duplicates.map((dup) => (
              <li key={dup.id}>
                <a
                  href={`/posters/${dup.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  {dup.title}
                </a>{" "}
                <span className="text-muted-foreground">
                  ({dup.reason === "similar_artwork"
                    ? "similar artwork"
                    : "matching details"})
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {a ? (
        <div className="mt-3 space-y-3">
          <ul className="divide-y divide-border/60">
            {suggestedTitle
              ? applyRow(
                  "title",
                  "Title",
                  {
                    value: suggestedTitle,
                    confidence: "medium",
                    source: "inferred",
                  },
                  [["title", suggestedTitle]],
                )
              : null}
            {applyRow("posterArtist", "Poster artist", a.posterArtist, [
              ["designer", a.posterArtist?.value ?? ""],
            ])}
            {applyRow("year", "Year", a.year, [["year", a.year?.value ?? ""]])}
            {applyRow("runSize", "Edition size", a.runSize, [
              ["runSize", a.runSize?.value.replace(/\D/g, "") ?? ""],
            ])}
            {applyRow("copyNumber", "Copy number", a.copyNumber, [
              ["copyNumber", a.copyNumber?.value.replace(/\D/g, "") ?? ""],
            ])}
            {applyRow("variantName", "Variant", a.variantName, [
              ["editionName", a.variantName?.value ?? ""],
            ])}
            {applyRow("technique", "Technique", a.technique, [
              ["technique", a.technique?.value ?? ""],
            ])}
            {applyRow("printer", "Printer", a.printer, [
              ["printer", a.printer?.value ?? ""],
            ])}
            {a.festivalName
              ? applyRow("festival", "Festival", a.festivalName, [
                  ["festivalName", a.festivalName.value],
                  ["festivalVenue", a.venue?.value ?? ""],
                  ["festivalCity", a.city?.value ?? ""],
                  ["festivalDate", /^\d{4}-\d{2}-\d{2}$/.test(a.date?.value ?? "") ? (a.date?.value as string) : ""],
                ])
              : null}
            {a.tourName
              ? applyRow("tour", "Tour", a.tourName, [
                  ["tourName", a.tourName.value],
                  ["tourArtist", primary?.value ?? ""],
                ])
              : null}
          </ul>

          {a.performers.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              Performers read from the poster:{" "}
              {a.performers.map((p, i) => (
                <span key={`${p.value}-${i}`}>
                  {i > 0 ? ", " : ""}
                  <span className="text-foreground">{p.value}</span>
                  {p.role !== "unknown" ? ` (${p.role})` : ""}
                </span>
              ))}
              {a.venue?.value ? ` · at ${a.venue.value}` : ""}
              {a.date?.value ? ` · ${a.date.value}` : ""}
            </p>
          ) : null}

          {data?.matches && data.matches.shows.length > 0 ? (
            <div className="text-xs text-muted-foreground">
              Matching shows already in Concert Collect{" "}
              <span className="rounded-full border border-border px-1.5 py-0.5 text-[10px] uppercase">
                from database
              </span>
              :{" "}
              {data.matches.shows.map((show, i) => (
                <span key={show.id}>
                  {i > 0 ? " · " : ""}
                  <a
                    href={`/shows/${show.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline"
                  >
                    {show.label} — {show.venueName}, {show.date}
                  </a>
                </span>
              ))}
            </div>
          ) : null}

          <p className="text-[11px] text-muted-foreground">
            Green = printed on the poster (hover for the exact text) ·
            amber = inferred by AI. Unreadable fields stay empty — nothing
            is invented, and nothing becomes verified data without review.
            {data?.usage
              ? ` Analysis cost ≈ $${(data.usage.estimatedCostCents / 100).toFixed(3)}.`
              : ""}
          </p>
        </div>
      ) : null}
    </div>
  );
}
