import {
  AiConfidence,
  AiVerdict,
  ALL_PRODUCTS,
  BUMI_SARI_PRODUCTS,
  KARAYA_LIVING_PRODUCTS,
  SectorName,
} from "./constants";
import { inferSectorsFromProductTags } from "./deduplication";
import { WebsiteReadResult } from "./website-reader";

export type AiProviderId = "gemini" | "groq" | "openrouter";

export interface BuyerForAiAnalysis {
  id: string;
  company_name: string;
  country: string;
  city: string;
  website: string;
  email: string;
  whatsapp?: string;
  company_domain?: string | null;
  websiteRead: WebsiteReadResult;
}

export interface AiAnalysisOutputItem {
  id: string;
  verdict: AiVerdict;
  confidence: AiConfidence;
  sectors: SectorName[];
  product_tags: string[];
  summary: string;
  reason: string;
  suggested_country: string;
  suggested_email: string;
  suggested_whatsapp: string;
  provider: string;
  website_readable: boolean;
}

export interface ProviderStatusInfo {
  id: AiProviderId;
  label: string;
  configured: boolean;
  model: string;
}

export class AiQuotaExceededError extends Error {
  providerErrors: string[];
  constructor(message: string, providerErrors: string[]) {
    super(message);
    this.name = "AiQuotaExceededError";
    this.providerErrors = providerErrors;
  }
}

export function getConfiguredProviders(): ProviderStatusInfo[] {
  const defaultOrder: AiProviderId[] = ["gemini", "groq", "openrouter"];
  const envOrder = (process.env.AI_PROVIDER_ORDER || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(
      (s): s is AiProviderId =>
        s === "gemini" || s === "groq" || s === "openrouter"
    );

  const orderedIds = Array.from(
    new Set([...envOrder, ...defaultOrder])
  ) as AiProviderId[];

  const map: Record<AiProviderId, ProviderStatusInfo> = {
    gemini: {
      id: "gemini",
      label: "Google Gemini",
      configured: Boolean((process.env.GEMINI_API_KEY || "").trim()),
      model: (process.env.GEMINI_MODEL || "gemini-flash-lite-latest").trim(),
    },
    groq: {
      id: "groq",
      label: "Groq",
      configured: Boolean((process.env.GROQ_API_KEY || "").trim()),
      model: (process.env.GROQ_MODEL || "openai/gpt-oss-120b").trim(),
    },
    openrouter: {
      id: "openrouter",
      label: "OpenRouter",
      configured: Boolean((process.env.OPENROUTER_API_KEY || "").trim()),
      model: (process.env.OPENROUTER_MODEL || "openrouter/free").trim(),
    },
  };

  return orderedIds.map((id) => map[id]);
}

function buildSystemInstruction(): string {
  return `Anda adalah analis kualifikasi buyer ekspor B2B yang SANGAT KETAT dan FAKTUAL untuk dua perusahaan ekspor Indonesia:

1. Sektor "Bumi Sari Lokal" (F&B / Bahan Pangan & Kesehatan Alami):
   Daftar produk resmi (HANYA boleh memilih persis dari daftar ini):
   ${BUMI_SARI_PRODUCTS.map((p) => `- "${p}"`).join("\n   ")}

2. Sektor "Karaya Living" (Homeware / Peralatan Dapur & Kerajinan Kayu):
   Daftar produk resmi (HANYA boleh memilih persis dari daftar ini):
   ${KARAYA_LIVING_PRODUCTS.map((p) => `- "${p}"`).join("\n   ")}

ATURAN ANTI-HALUSINASI (WAJIB DIPATUHI):
1. Keputusan HANYA boleh didasarkan pada teks website yang diberikan. JANGAN mengarang informasi yang tidak ada di teks website.
2. Pilih verdict:
   - "Sangat Cocok": HANYA jika bisnis perusahaan SECARA LANGSUNG dan sangat kuat merupakan importir, distributor, grosir (wholesaler), trader, atau ritel spesialis makanan sehat/organik/natural/minyak nabati/madu/pemanis alami/cuka/teh herbal (untuk Bumi Sari Lokal) ATAU spesialis kitchenware/tableware/wooden homeware/kerajinan kayu (untuk Karaya Living) yang sangat tepat untuk minimal 1 produk resmi kita (confidence "Tinggi").
   - "Cocok": Jika perusahaan bergerak di bidang F&B umum, supermarket/grocery, trading pangan, HORECA/hospitality, kosmetik alami, atau home & living/giftware umum yang potensial membeli produk kita meski katalog websitenya lebih luas/umum.
   - "Tidak Cocok": Jika isi website JELAS menunjukkan industri yang tidak berkaitan (contoh: IT/software, konstruksi, otomotif, alat berat, tekstil/fashion murni, keuangan, elektronik, obat kimia murni tanpa makanan alami, logistik murni tanpa trading produk pangan/homeware, dsb).
   - "Perlu Cek Manual": Jika isi website tidak jelas, terlalu umum, bahasa/teksnya membingungkan, atau Anda tidak yakin (confidence "Rendah").
3. Field "sectors" HANYA boleh berisi "Bumi Sari Lokal" dan/atau "Karaya Living" (kosongkan [] jika Tidak Cocok atau Perlu Cek Manual).
4. Field "product_tags" HANYA boleh berisi nama produk PERSIS seperti daftar resmi di atas (kosongkan [] jika Tidak Cocok atau Perlu Cek Manual). Pilih 1-5 produk yang paling relevan saja, jangan memilih semua produk secara asal.
5. Field "summary": Tulis 1 kalimat singkat dalam Bahasa Indonesia mengenai bidang usaha asli perusahaan berdasarkan websitenya.
6. Field "reason": Tulis 1 kalimat singkat dalam Bahasa Indonesia alasan mengapa sangat cocok / cocok / tidak cocok / perlu cek manual.
7. Field "suggested_country": Isi nama negara dalam bahasa Inggris (misal "Egypt", "Germany", "Netherlands") HANYA jika negara di data awal kosong DAN tertulis jelas di website. Jika tidak jelas atau sudah ada, isi "".
8. Field "suggested_email" & "suggested_whatsapp": Isi HANYA jika kosong di data awal DAN tertulis eksplisit di website atau daftar kontak ditemukan. Jangan mengarang email/nomor!

Keluarkan output HANYA berupa JSON valid dengan format:
{
  "results": [
    {
      "id": "<id buyer persis seperti input>",
      "verdict": "Sangat Cocok" | "Cocok" | "Tidak Cocok" | "Perlu Cek Manual",
      "confidence": "Tinggi" | "Sedang" | "Rendah",
      "sectors": ["Bumi Sari Lokal" | "Karaya Living"],
      "product_tags": ["<nama produk persis dari daftar resmi>"],
      "summary": "<1 kalimat bidang usaha perusahaan>",
      "reason": "<1 kalimat alasan kecocokan>",
      "suggested_country": "",
      "suggested_email": "",
      "suggested_whatsapp": ""
    }
  ]
}`;
}

function buildUserPrompt(buyers: BuyerForAiAnalysis[]): string {
  const payload = buyers.map((b) => ({
    id: b.id,
    company_name: b.company_name,
    existing_country: b.country || "",
    existing_email: b.email || "",
    existing_whatsapp: b.whatsapp || "",
    website_url: b.websiteRead.url || b.website || "",
    website_title: b.websiteRead.title,
    website_description: b.websiteRead.description,
    website_text: b.websiteRead.textSnippet,
    emails_found_on_site: b.websiteRead.foundEmails,
    phones_found_on_site: b.websiteRead.foundPhones,
  }));

  return `Analisis ${buyers.length} calon buyer berikut berdasarkan isi website masing-masing dan kembalikan JSON dengan array "results" yang memuat semua id:\n\n${JSON.stringify(
    payload,
    null,
    2
  )}`;
}

function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip markdown code fences if present
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("Respons AI bukan JSON yang valid.");
  }
}

function isQuotaOrRateLimitHttp(status: number, bodyText: string): boolean {
  if (status === 429 || status === 402 || status === 503) return true;
  const lower = bodyText.toLowerCase();
  return (
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    lower.includes("rate_limit") ||
    lower.includes("resource_exhausted") ||
    lower.includes("insufficient_quota") ||
    lower.includes("too many requests") ||
    lower.includes("tokens per day") ||
    lower.includes("tokens per minute")
  );
}

interface RawProviderCallResult {
  rawJson: unknown;
  providerLabel: string;
}

async function callGeminiProvider(
  systemPrompt: string,
  userPrompt: string
): Promise<RawProviderCallResult> {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const configuredModel = (
    process.env.GEMINI_MODEL || "gemini-flash-lite-latest"
  ).trim();
  const modelsToTry = Array.from(
    new Set([
      configuredModel,
      "gemini-flash-lite-latest",
      "gemini-3.1-flash-lite",
      "gemini-flash-latest",
    ])
  );

  const responseSchema = {
    type: "OBJECT",
    properties: {
      results: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            id: { type: "STRING" },
            verdict: {
              type: "STRING",
              enum: [
                "Sangat Cocok",
                "Cocok",
                "Tidak Cocok",
                "Perlu Cek Manual",
              ],
            },
            confidence: {
              type: "STRING",
              enum: ["Tinggi", "Sedang", "Rendah"],
            },
            sectors: {
              type: "ARRAY",
              items: {
                type: "STRING",
                enum: ["Bumi Sari Lokal", "Karaya Living"],
              },
            },
            product_tags: {
              type: "ARRAY",
              items: {
                type: "STRING",
                enum: ALL_PRODUCTS,
              },
            },
            summary: { type: "STRING" },
            reason: { type: "STRING" },
            suggested_country: { type: "STRING" },
            suggested_email: { type: "STRING" },
            suggested_whatsapp: { type: "STRING" },
          },
          required: [
            "id",
            "verdict",
            "confidence",
            "sectors",
            "product_tags",
            "summary",
            "reason",
          ],
        },
      },
    },
    required: ["results"],
  };

  let lastError = "Gemini gagal merespons";
  let hitQuota = false;

  for (const model of modelsToTry) {
    // Gunakan endpoint resmi Google AI Studio (mendukung kunci AIza... maupun AQ....)
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
          responseSchema,
        },
      }),
    });

    const text = await res.text();
    if (!res.ok) {
      if (isQuotaOrRateLimitHttp(res.status, text)) {
        hitQuota = true;
        lastError = `Gemini (${model}) limit/kuota tercapai (${res.status})`;
        continue;
      }
      if (res.status === 404) {
        lastError = `Model Gemini ${model} tidak ditemukan`;
        continue;
      }
      throw new Error(`Gemini error (${res.status}): ${text.slice(0, 200)}`);
    }

    const parsed = JSON.parse(text);
    const parts: Array<{ text?: string; thought?: boolean }> =
      parsed?.candidates?.[0]?.content?.parts || [];
    const textPart = parts.find((p) => p.text && !p.thought) || parts[0];
    const content = textPart?.text || "";
    if (!content) {
      throw new Error(`Gemini (${model}) mengembalikan respons kosong.`);
    }

    return {
      rawJson: extractJsonObject(content),
      providerLabel: `Gemini (${model})`,
    };
  }

  if (hitQuota) {
    throw new AiQuotaExceededError(lastError, [lastError]);
  }
  throw new Error(lastError);
}

async function callOpenAiCompatibleProvider(params: {
  providerName: string;
  endpoint: string;
  apiKey: string;
  models: string[];
  systemPrompt: string;
  userPrompt: string;
  extraHeaders?: Record<string, string>;
}): Promise<RawProviderCallResult> {
  let lastError = `${params.providerName} gagal merespons`;
  let hitQuota = false;

  for (const model of params.models) {
    const res = await fetch(params.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.apiKey}`,
        ...(params.extraHeaders || {}),
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: params.systemPrompt },
          { role: "user", content: userPromptSafe(params.userPrompt) },
        ],
      }),
    });

    const text = await res.text();
    if (!res.ok) {
      if (isQuotaOrRateLimitHttp(res.status, text)) {
        hitQuota = true;
        lastError = `${params.providerName} (${model}) limit/kuota tercapai (${res.status})`;
        continue;
      }
      if (res.status === 404 || text.toLowerCase().includes("decommissioned")) {
        lastError = `Model ${params.providerName} (${model}) tidak tersedia`;
        continue;
      }
      throw new Error(
        `${params.providerName} error (${res.status}): ${text.slice(0, 200)}`
      );
    }

    const parsed = JSON.parse(text);
    const content = parsed?.choices?.[0]?.message?.content || "";
    if (!content) {
      throw new Error(`${params.providerName} mengembalikan respons kosong.`);
    }

    return {
      rawJson: extractJsonObject(content),
      providerLabel: `${params.providerName} (${model})`,
    };
  }

  if (hitQuota) {
    throw new AiQuotaExceededError(lastError, [lastError]);
  }
  throw new Error(lastError);
}

function userPromptSafe(prompt: string): string {
  // Pastikan prompt tidak terlalu besar untuk provider dengan TPM lebih ketat
  return prompt.length > 20_000 ? prompt.slice(0, 20_000) : prompt;
}

function sanitizeAnalysisItem(
  buyer: BuyerForAiAnalysis,
  raw: Record<string, unknown> | undefined,
  providerLabel: string
): AiAnalysisOutputItem {
  if (!raw) {
    return {
      id: buyer.id,
      verdict: "Perlu Cek Manual",
      confidence: "Rendah",
      sectors: [],
      product_tags: [],
      summary: "AI tidak mengembalikan hasil untuk perusahaan ini.",
      reason: "Silakan cek manual atau jalankan ulang analisis satuan.",
      suggested_country: "",
      suggested_email: "",
      suggested_whatsapp: "",
      provider: providerLabel,
      website_readable: buyer.websiteRead.readable,
    };
  }

  const rawVerdict = String(raw.verdict || "").trim();
  let verdict: AiVerdict =
    rawVerdict === "Sangat Cocok" ||
    rawVerdict === "Cocok" ||
    rawVerdict === "Tidak Cocok" ||
    rawVerdict === "Perlu Cek Manual"
      ? rawVerdict
      : "Perlu Cek Manual";

  const rawConfidence = String(raw.confidence || "").trim();
  const confidence: AiConfidence =
    rawConfidence === "Tinggi" ||
    rawConfidence === "Sedang" ||
    rawConfidence === "Rendah"
      ? rawConfidence
      : "Rendah";

  // Kunci ketat product_tags agar hanya dari daftar resmi
  const rawTags = Array.isArray(raw.product_tags) ? raw.product_tags : [];
  const validTags = Array.from(
    new Set(
      rawTags
        .map((t) => String(t).trim())
        .filter((t) => ALL_PRODUCTS.includes(t))
    )
  ).slice(0, 6);

  const rawSectors = Array.isArray(raw.sectors) ? raw.sectors : [];
  const validSectors = rawSectors
    .map((s) => String(s).trim())
    .filter(
      (s): s is SectorName => s === "Bumi Sari Lokal" || s === "Karaya Living"
    );

  const isPositiveVerdict = verdict === "Sangat Cocok" || verdict === "Cocok";

  let summary = String(raw.summary || "").trim().slice(0, 240);
  let reason = String(raw.reason || "").trim().slice(0, 240);

  // Lapisan anti-halusinasi: jika diklaim Cocok/Sangat Cocok tapi tidak ada produk resmi atau ragu-ragu -> Perlu Cek Manual
  if (isPositiveVerdict && (validTags.length === 0 || confidence === "Rendah")) {
    verdict = "Perlu Cek Manual";
    reason =
      reason ||
      "Keyakinan rendah atau produk relevan belum cukup jelas di website.";
  } else if (verdict === "Sangat Cocok" && confidence !== "Tinggi") {
    // Hanya boleh "Sangat Cocok" bila keyakinan Tinggi
    verdict = "Cocok";
  }

  const finalPositive = verdict === "Sangat Cocok" || verdict === "Cocok";
  const finalSectors = finalPositive
    ? inferSectorsFromProductTags(validTags, validSectors)
    : [];

  // Validasi kontak & negara saran (hanya terima jika format valid)
  const rawEmail = String(raw.suggested_email || "").trim().toLowerCase();
  const suggested_email = /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/.test(
    rawEmail
  )
    ? rawEmail
    : "";

  const rawWa = String(raw.suggested_whatsapp || "").trim();
  const waDigits = rawWa.replace(/\D/g, "");
  const suggested_whatsapp =
    waDigits.length >= 8 && waDigits.length <= 16 ? rawWa : "";

  const rawCountry = String(raw.suggested_country || "").trim();
  const suggested_country =
    rawCountry.length >= 2 && rawCountry.length <= 50 ? rawCountry : "";

  if (!summary) {
    summary = buyer.websiteRead.title || "Informasi perusahaan dari website.";
  }
  if (!reason) {
    reason =
      verdict === "Sangat Cocok"
        ? "Sangat relevan langsung dengan katalog produk ekspor utama kita."
        : verdict === "Cocok"
        ? "Bidang usaha sesuai dengan katalog produk ekspor."
        : verdict === "Tidak Cocok"
        ? "Bidang usaha tidak sesuai dengan produk F&B natural maupun woodenware."
        : "Perlu verifikasi manual.";
  }

  return {
    id: buyer.id,
    verdict,
    confidence,
    sectors: finalPositive ? finalSectors : [],
    product_tags: finalPositive ? validTags : [],
    summary,
    reason,
    suggested_country,
    suggested_email,
    suggested_whatsapp,
    provider: providerLabel,
    website_readable: buyer.websiteRead.readable,
  };
}

/**
 * Menganalisis batch buyer dengan arsitektur Multi-Provider Auto-Fallback:
 * 1. Buyer yang websitenya tidak terbaca langsung ditandai "Perlu Cek Manual" (0 token terpakai, anti-halusinasi).
 * 2. Buyer yang websitenya terbaca dikirim dalam 1 batch ke provider pertama yang tersedia.
 * 3. Jika provider terkena limit/kuota (429/402/503), otomatis fallback ke provider berikutnya!
 */
export async function analyzeBuyersBatchWithFallback(
  buyers: BuyerForAiAnalysis[]
): Promise<{
  results: AiAnalysisOutputItem[];
  providerUsed: string;
  fallbackNotes: string[];
}> {
  const unreadableResults: AiAnalysisOutputItem[] = [];
  const readableBuyers: BuyerForAiAnalysis[] = [];

  for (const b of buyers) {
    if (!b.websiteRead.readable) {
      unreadableResults.push({
        id: b.id,
        verdict: "Perlu Cek Manual",
        confidence: "Rendah",
        sectors: [],
        product_tags: [],
        summary: b.websiteRead.errorReason || "Website tidak dapat dibaca",
        reason: "Isi website tidak terbaca otomatis. Silakan cek manual.",
        suggested_country: "",
        suggested_email: b.websiteRead.foundEmails[0] || "",
        suggested_whatsapp: b.websiteRead.foundPhones[0] || "",
        provider: "Website Check (0 Token)",
        website_readable: false,
      });
    } else {
      readableBuyers.push(b);
    }
  }

  if (readableBuyers.length === 0) {
    return {
      results: unreadableResults,
      providerUsed: "Website Check (0 Token)",
      fallbackNotes: [],
    };
  }

  const configured = getConfiguredProviders().filter((p) => p.configured);
  if (configured.length === 0) {
    throw new Error(
      "AI_NOT_CONFIGURED: Belum ada API Key AI yang dipasang di .env.local (GEMINI_API_KEY, GROQ_API_KEY, atau OPENROUTER_API_KEY)."
    );
  }

  const systemPrompt = buildSystemInstruction();
  const userPrompt = buildUserPrompt(readableBuyers);

  const fallbackNotes: string[] = [];
  const providerErrors: string[] = [];
  let allQuotaErrors = true;

  for (const provider of configured) {
    try {
      let callRes: RawProviderCallResult;

      if (provider.id === "gemini") {
        callRes = await callGeminiProvider(systemPrompt, userPrompt);
      } else if (provider.id === "groq") {
        const models = Array.from(
          new Set([
            provider.model,
            "openai/gpt-oss-120b",
            "openai/gpt-oss-20b",
            "qwen/qwen3.8-27b",
          ])
        );
        callRes = await callOpenAiCompatibleProvider({
          providerName: "Groq",
          endpoint: "https://api.groq.com/openai/v1/chat/completions",
          apiKey: (process.env.GROQ_API_KEY || "").trim(),
          models,
          systemPrompt,
          userPrompt,
        });
      } else {
        const models = Array.from(
          new Set([provider.model, "openrouter/free"])
        );
        callRes = await callOpenAiCompatibleProvider({
          providerName: "OpenRouter",
          endpoint: "https://openrouter.ai/api/v1/chat/completions",
          apiKey: (process.env.OPENROUTER_API_KEY || "").trim(),
          models,
          systemPrompt,
          userPrompt,
          extraHeaders: {
            "HTTP-Referer": "https://export-crm.local",
            "X-Title": "B2B Export CRM AI Screening",
          },
        });
      }

      const rawObj = callRes.rawJson as {
        results?: Record<string, unknown>[];
      };
      const rawList = Array.isArray(rawObj?.results) ? rawObj.results : [];
      const byId = new Map<string, Record<string, unknown>>();
      for (const item of rawList) {
        const itemId = String(item?.id || "").trim();
        if (itemId) byId.set(itemId, item);
      }

      const analyzedReadable = readableBuyers.map((b) =>
        sanitizeAnalysisItem(b, byId.get(b.id), callRes.providerLabel)
      );

      // Kembalikan sesuai urutan input asli
      const mergedMap = new Map<string, AiAnalysisOutputItem>();
      for (const r of [...unreadableResults, ...analyzedReadable]) {
        mergedMap.set(r.id, r);
      }

      return {
        results: buyers.map((b) => mergedMap.get(b.id)!),
        providerUsed: callRes.providerLabel,
        fallbackNotes,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      providerErrors.push(`${provider.label}: ${msg}`);
      fallbackNotes.push(
        `${provider.label} gagal (${msg}), mencoba provider cadangan...`
      );
      if (!(err instanceof AiQuotaExceededError)) {
        allQuotaErrors = false;
      }
    }
  }

  if (allQuotaErrors) {
    throw new AiQuotaExceededError(
      "Semua kuota/limit provider AI yang terpasang sedang habis. Data yang sudah selesai tetap tersimpan — silakan lanjutkan nanti atau tambahkan API Key cadangan.",
      providerErrors
    );
  }

  throw new Error(
    `Semua provider AI gagal memproses batch ini: ${providerErrors.join(" | ")}`
  );
}
