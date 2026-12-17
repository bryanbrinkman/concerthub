"use client";

import * as React from "react";
import { AlertTriangle, Check, ImagePlus, Loader2, ScanSearch } from "lucide-react";

import { quickAddPosterAction } from "@/app/add/actions";
import { prepareUpload } from "@/lib/client-image";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/form-controls";
import type { PosterAnalysis } from "@/lib/ai";

const CLOUD = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
const PRESET = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;

type RowStatus = "uploading" | "ready" | "analyzing" | "saving" | "saved" | "error";

interface Row {
  key: string;
  url?: string;
  hash?: string;
  status: RowStatus;
  title: string;
  designer: string;
  year: string;
  savedId?: string;
  message?: string;
  duplicates?: Array<{ id: string; title: string }>;
}

/**
 * Batch cataloging review queue: drop a stack of poster photos, each
 * becomes a row (EXIF-stripped + hashed on-device, uploaded once), AI
 * suggests the basics per row when configured, and nothing is saved
 * until the collector reviews and hits Save on that row. Records land
 * as normal owned posters — fully editable afterward.
 */
export function BatchCatalog({ aiEnabled }: { aiEnabled: boolean }) {
  const [rows, setRows] = React.useState<Row[]>([]);
  const [dragging, setDragging] = React.useState(false);
  const canUpload = Boolean(CLOUD && PRESET);

  const patch = (key: string, partial: Partial<Row>) =>
    setRows((list) =>
      list.map((row) => (row.key === key ? { ...row, ...partial } : row)),
    );

  async function addFiles(files: File[]) {
    const images = files.filter((f) => f.type.startsWith("image/")).slice(0, 20);
    for (const file of images) {
      const key = `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setRows((list) => [
        ...list,
        {
          key,
          status: "uploading",
          title: "",
          designer: "",
          year: "",
        },
      ]);
      try {
        const prepared = await prepareUpload(file);
        const body = new FormData();
        body.append("file", prepared.file);
        body.append("upload_preset", PRESET as string);
        const res = await fetch(
          `https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`,
          { method: "POST", body },
        );
        if (!res.ok) throw new Error(`upload failed (${res.status})`);
        const data = (await res.json()) as { secure_url?: string };
        if (!data.secure_url) throw new Error("no URL returned");
        patch(key, { url: data.secure_url, hash: prepared.hash, status: "ready" });
      } catch (error) {
        patch(key, {
          status: "error",
          message: error instanceof Error ? error.message : "Upload failed",
        });
      }
    }
  }

  async function analyzeRow(row: Row) {
    if (!row.url) return;
    patch(row.key, { status: "analyzing", message: undefined });
    try {
      const res = await fetch("/api/ai-analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl: row.url, imageHash: row.hash }),
      });
      const data = (await res.json()) as {
        analysis?: PosterAnalysis;
        duplicates?: Array<{ id: string; title: string }>;
        error?: string;
      };
      if (!res.ok || !data.analysis) {
        patch(row.key, {
          status: "ready",
          message: data.error ?? "Analysis failed — fill the fields by hand.",
        });
        return;
      }
      const a = data.analysis;
      const primary =
        a.performers.find((p) => p.role === "headliner") ?? a.performers[0];
      const suggested = primary
        ? [primary.value, a.venue?.value, a.year?.value].filter(Boolean).join(" — ")
        : "";
      setRows((list) =>
        list.map((r) =>
          r.key === row.key
            ? {
                ...r,
                status: "ready",
                title: r.title || suggested,
                designer: r.designer || (a.posterArtist?.value ?? ""),
                year: r.year || (a.year?.value ?? ""),
                duplicates: data.duplicates?.slice(0, 3),
                message: undefined,
              }
            : r,
        ),
      );
    } catch {
      patch(row.key, { status: "ready", message: "Analyzer unreachable." });
    }
  }

  async function saveRow(row: Row) {
    if (!row.url || !row.title.trim()) {
      patch(row.key, { message: "A title is required before saving." });
      return;
    }
    patch(row.key, { status: "saving", message: undefined });
    const body = new FormData();
    body.append("title", row.title.trim());
    body.append("designer", row.designer.trim());
    body.append("year", row.year.trim());
    body.append("imageUrl", row.url);
    if (row.hash) body.append("imageHash", row.hash);
    const result = await quickAddPosterAction(body);
    if (result.ok) {
      patch(row.key, { status: "saved", savedId: result.id });
    } else {
      patch(row.key, { status: "ready", message: result.error });
    }
  }

  if (!canUpload) {
    return (
      <p className="rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
        Uploads aren&apos;t configured (Cloudinary env vars missing) — use
        the single add-poster form with image URLs instead.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void addFiles(Array.from(e.dataTransfer.files));
        }}
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
          dragging ? "border-primary bg-primary/[0.06]" : "border-border hover:border-white/25"
        }`}
      >
        <ImagePlus className="h-6 w-6 text-muted-foreground" />
        <span className="text-sm">
          Drop a stack of poster photos, or click to pick (up to 20)
        </span>
        <span className="text-xs text-muted-foreground">
          Photos are metadata-stripped on your device before upload.
        </span>
        <input
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          onChange={(e) => {
            void addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </label>

      {rows.length > 0 ? (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li
              key={row.key}
              className="flex flex-wrap items-start gap-3 rounded-lg border border-border bg-card p-3"
            >
              <div className="h-24 w-20 shrink-0 overflow-hidden rounded-md border border-white/10 bg-black/40">
                {row.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={row.url}
                    alt=""
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center">
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <input
                  value={row.title}
                  onChange={(e) => patch(row.key, { title: e.target.value })}
                  placeholder="Title (required)"
                  disabled={row.status === "saved"}
                  className={inputClass}
                />
                <div className="flex gap-1.5">
                  <input
                    value={row.designer}
                    onChange={(e) => patch(row.key, { designer: e.target.value })}
                    placeholder="Poster artist"
                    disabled={row.status === "saved"}
                    className={inputClass}
                  />
                  <input
                    value={row.year}
                    onChange={(e) => patch(row.key, { year: e.target.value })}
                    placeholder="Year"
                    inputMode="numeric"
                    disabled={row.status === "saved"}
                    className={`${inputClass} w-24 flex-none`}
                  />
                </div>
                {row.duplicates && row.duplicates.length > 0 ? (
                  <p className="flex items-center gap-1 text-xs text-amber-300">
                    <AlertTriangle className="h-3 w-3" />
                    Similar:{" "}
                    {row.duplicates.map((dup, i) => (
                      <span key={dup.id}>
                        {i > 0 ? ", " : ""}
                        <a
                          href={`/posters/${dup.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline"
                        >
                          {dup.title}
                        </a>
                      </span>
                    ))}
                  </p>
                ) : null}
                {row.message ? (
                  <p className="text-xs text-amber-300">{row.message}</p>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-col gap-1.5">
                {row.status === "saved" ? (
                  <Button asChild size="sm" variant="secondary">
                    <a href={row.savedId ? `/posters/${row.savedId}` : "/my-posters"}>
                      <Check />
                      Saved — view
                    </a>
                  </Button>
                ) : (
                  <>
                    {aiEnabled ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={row.status !== "ready"}
                        onClick={() => void analyzeRow(row)}
                      >
                        {row.status === "analyzing" ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <ScanSearch />
                        )}
                        Analyze
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      disabled={row.status !== "ready" || !row.title.trim()}
                      onClick={() => void saveRow(row)}
                    >
                      {row.status === "saving" ? (
                        <Loader2 className="animate-spin" />
                      ) : null}
                      Save
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
