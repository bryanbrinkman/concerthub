/**
 * AI poster analysis — provider abstraction (server-side only).
 *
 * Feature-flagged: everything degrades to the manual form when no
 * provider is configured (`aiCatalogingEnabled()` is false without
 * ANTHROPIC_API_KEY). The key never leaves the server; model output is
 * UNTRUSTED input — it is schema-validated, sanitized, run through the
 * performer-hygiene filters, and only ever PREFILLS a form the user
 * reviews. Nothing the model says becomes verified data.
 *
 * Honesty contract (enforced by prompt + validation):
 *  - source "image_text": the value is visibly printed on the poster
 *    (an evidence quote is required).
 *  - source "inferred": the model deduced it (e.g. year from "NYE '99").
 *  - Absent information stays null — the model is told to NEVER guess
 *    artist attributions, edition sizes, dates, or venues.
 *  - Database matches are labeled separately by the API route; they
 *    never come from the model.
 */

export type Confidence = "high" | "medium" | "low";
export type FieldSource = "image_text" | "inferred";

export interface ExtractedField {
  value: string;
  confidence: Confidence;
  source: FieldSource;
  /** Exact text on the poster backing the value (image_text only). */
  evidence?: string;
}

export interface ExtractedPerformer extends ExtractedField {
  role: "headliner" | "support" | "unknown";
}

export interface PosterAnalysis {
  visibleText: string;
  performers: ExtractedPerformer[];
  venue: ExtractedField | null;
  city: ExtractedField | null;
  /** ISO yyyy-mm-dd when fully printed; partial text otherwise. */
  date: ExtractedField | null;
  year: ExtractedField | null;
  tourName: ExtractedField | null;
  festivalName: ExtractedField | null;
  posterArtist: ExtractedField | null;
  runSize: ExtractedField | null;
  copyNumber: ExtractedField | null;
  variantName: ExtractedField | null;
  technique: ExtractedField | null;
  printer: ExtractedField | null;
}

export interface AnalysisUsage {
  inputTokens: number;
  outputTokens: number;
  estimatedCostCents: number;
  model: string;
}

export interface AnalysisResult {
  ok: boolean;
  analysis?: PosterAnalysis;
  usage?: AnalysisUsage;
  error?: string;
}

export const aiCatalogingEnabled = (): boolean =>
  Boolean(process.env.ANTHROPIC_API_KEY);

const MODEL = process.env.AI_POSTER_MODEL ?? "claude-sonnet-5-5";

/** Rough price table (USD per million tokens) for cost ESTIMATES only —
 * check current pricing; the admin panel labels these as estimates. */
const PRICE_PER_MTOK: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5-5": { input: 3, output: 15 },
  "claude-haiku-5-5": { input: 1, output: 5 },
  "claude-opus-5-5": { input: 15, output: 75 },
};

const PROMPT = `You are cataloging a concert poster for a collector archive. Look at the image and extract ONLY what you can actually see or soundly infer.

Rules — these are strict:
1. "source": "image_text" means the value is printed on the poster. You MUST include "evidence": the exact text as printed.
2. "source": "inferred" means you deduced it from what's visible (e.g. year from "New Year's Eve '99"). Use sparingly, confidence at most "medium".
3. NEVER guess an artist attribution, edition size, date, or venue that isn't supported by the image. If it isn't there, use null. An empty field is correct; an invented one is harmful.
4. Do not use outside knowledge to fill in facts not on the poster (you may use it to read stylized lettering correctly).
5. Days/stage names/schedule labels are not performers.

Return ONLY a JSON object, no other text, with exactly these keys:
{
  "visibleText": "full transcription of all legible text on the poster",
  "performers": [{"value": "name", "role": "headliner|support|unknown", "confidence": "high|medium|low", "source": "image_text", "evidence": "..."}],
  "venue": {"value": "...", "confidence": "...", "source": "...", "evidence": "..."} or null,
  "city": ... or null,
  "date": (ISO yyyy-mm-dd if fully printed, else the printed text) or null,
  "year": ... or null,
  "tourName": ... or null,
  "festivalName": ... or null,
  "posterArtist": (the print designer's signature/credit, NOT the band) or null,
  "runSize": (edition size, digits only) or null,
  "copyNumber": ... or null,
  "variantName": (e.g. "foil", "AP") or null,
  "technique": (e.g. "screen print" if printed on the poster) or null,
  "printer": (print shop credit) or null
}`;

/* ---- validation: model output is untrusted ---- */

const clean = (value: unknown, max = 200): string =>
  String(value ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const CONFIDENCES = new Set(["high", "medium", "low"]);
const SOURCES = new Set(["image_text", "inferred"]);
const ROLES = new Set(["headliner", "support", "unknown"]);

function field(raw: unknown): ExtractedField | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const value = clean(r.value);
  if (!value) return null;
  const source = SOURCES.has(String(r.source))
    ? (String(r.source) as FieldSource)
    : "inferred";
  return {
    value,
    source,
    confidence: CONFIDENCES.has(String(r.confidence))
      ? (String(r.confidence) as Confidence)
      : "low",
    evidence: source === "image_text" ? clean(r.evidence) || undefined : undefined,
  };
}

export function validateAnalysis(raw: unknown): PosterAnalysis | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const performers: ExtractedPerformer[] = [];
  if (Array.isArray(r.performers)) {
    for (const entry of r.performers.slice(0, 30)) {
      const base = field(entry);
      if (!base) continue;
      const role = ROLES.has(String((entry as Record<string, unknown>).role))
        ? (String((entry as Record<string, unknown>).role) as ExtractedPerformer["role"])
        : "unknown";
      performers.push({ ...base, role });
    }
  }
  return {
    visibleText: clean(r.visibleText, 4000),
    performers,
    venue: field(r.venue),
    city: field(r.city),
    date: field(r.date),
    year: field(r.year),
    tourName: field(r.tourName),
    festivalName: field(r.festivalName),
    posterArtist: field(r.posterArtist),
    runSize: field(r.runSize),
    copyNumber: field(r.copyNumber),
    variantName: field(r.variantName),
    technique: field(r.technique),
    printer: field(r.printer),
  };
}

/* ---- the provider (Anthropic Messages API, plain fetch) ---- */

export async function analyzePosterImage(
  imageUrl: string,
): Promise<AnalysisResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { ok: false, error: "AI cataloging isn't configured." };

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 2000,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "url", url: imageUrl } },
              { type: "text", text: PROMPT },
            ],
          },
        ],
      }),
      cache: "no-store",
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.warn(`[ai] analyze failed: HTTP ${res.status} ${detail.slice(0, 200)}`);
      return { ok: false, error: `The AI provider returned ${res.status}.` };
    }
    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text =
      data.content?.find((block) => block.type === "text")?.text ?? "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
    const analysis = validateAnalysis(parsed);
    if (!analysis) {
      return { ok: false, error: "Couldn't read a valid result from the model." };
    }
    const inputTokens = data.usage?.input_tokens ?? 0;
    const outputTokens = data.usage?.output_tokens ?? 0;
    const price = PRICE_PER_MTOK[MODEL] ?? { input: 3, output: 15 };
    return {
      ok: true,
      analysis,
      usage: {
        inputTokens,
        outputTokens,
        model: MODEL,
        estimatedCostCents:
          Math.round(
            ((inputTokens * price.input + outputTokens * price.output) / 1e6) *
              100 *
              100,
          ) / 100,
      },
    };
  } catch (error) {
    console.warn("[ai] analyze failed:", error);
    return { ok: false, error: "Couldn't reach the AI provider." };
  }
}

/** Hamming distance between two 16-hex-char dHashes (0–64; ≤10 ≈ same
 * artwork under different photo conditions). -1 when not comparable. */
export function hashDistance(a?: string | null, b?: string | null): number {
  if (!a || !b || a.length !== 16 || b.length !== 16) return -1;
  let distance = 0;
  for (let i = 0; i < 16; i++) {
    const xor = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    distance += [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4][xor];
  }
  return distance;
}
