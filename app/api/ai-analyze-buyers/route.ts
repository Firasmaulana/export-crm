import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  AiQuotaExceededError,
  analyzeBuyersBatchWithFallback,
  BuyerForAiAnalysis,
  getConfiguredProviders,
} from "@/lib/ai-providers";
import { readBuyerWebsite } from "@/lib/website-reader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface IncomingBuyerPayload {
  id: string;
  company_name: string;
  country?: string;
  city?: string;
  website?: string;
  email?: string;
  whatsapp?: string;
  company_domain?: string | null;
}

async function verifyAuthorizedMember(
  req: NextRequest
): Promise<{ ok: boolean; error?: string }> {
  const rawUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "")
    .trim()
    .replace(/\/rest\/v1\/?$/i, "")
    .replace(/\/+$/, "");
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();

  const supabaseEnabled =
    Boolean(rawUrl) &&
    Boolean(anonKey) &&
    !rawUrl.includes("your-project-ref.supabase.co") &&
    rawUrl.startsWith("http");

  if (!supabaseEnabled) {
    // Mode lokal tanpa Supabase: izinkan
    return { ok: true };
  }

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return { ok: false, error: "Sesi login tidak ditemukan. Silakan login ulang." };
  }

  const supabase = createClient(rawUrl, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });

  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData?.user?.email) {
    return {
      ok: false,
      error: `Sesi login tidak valid atau kedaluwarsa (${userError?.message || "unauthenticated"}). Silakan refresh / login ulang.`,
    };
  }

  // Pastikan user adalah anggota tim berstatus approved
  const { data: memberRow, error: memberError } = await supabase
    .from("team_members")
    .select("status")
    .ilike("email", userData.user.email)
    .maybeSingle();

  if (memberError) {
    // Jika tabel team_members belum disetup, tetap izinkan user terautentikasi
    if (
      memberError.code === "42P01" ||
      memberError.message.toLowerCase().includes("does not exist")
    ) {
      return { ok: true };
    }
    return {
      ok: false,
      error: `Gagal memverifikasi keanggotaan tim (${memberError.message}).`,
    };
  }

  if (!memberRow || memberRow.status !== "approved") {
    return { ok: false, error: "Hanya anggota tim yang disetujui yang dapat menggunakan AI Screening." };
  }

  return { ok: true };
}

/**
 * GET /api/ai-analyze-buyers
 * Mengecek provider AI mana saja yang sudah terpasang API Key-nya di server (tanpa membocorkan key).
 */
export async function GET(req: NextRequest) {
  const auth = await verifyAuthorizedMember(req);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: 401, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const providers = getConfiguredProviders();
  const runtimeEnv = process.env.VERCEL_ENV || "local";
  return NextResponse.json(
    {
      configured: providers.some((p) => p.configured),
      providers,
      runtimeEnv,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

/**
 * POST /api/ai-analyze-buyers
 * Menerima 1-5 buyer, membaca websitenya secara paralel, lalu menganalisis dengan Multi-Provider AI.
 */
export async function POST(req: NextRequest) {
  const auth = await verifyAuthorizedMember(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: 401 });
  }

  try {
    const body = (await req.json()) as { buyers?: IncomingBuyerPayload[] };
    const buyers = Array.isArray(body?.buyers) ? body.buyers : [];

    if (buyers.length === 0) {
      return NextResponse.json(
        { error: "Daftar buyer untuk dianalisis kosong." },
        { status: 400 }
      );
    }

    if (buyers.length > 5) {
      return NextResponse.json(
        { error: "Maksimal 5 buyer per batch agar tetap akurat dan tidak timeout." },
        { status: 400 }
      );
    }

    // 1. Baca semua website dalam batch ini secara paralel
    const enrichedBuyers: BuyerForAiAnalysis[] = await Promise.all(
      buyers.map(async (b) => {
        const websiteRead = await readBuyerWebsite(b.website, b.company_domain);
        return {
          id: String(b.id),
          company_name: String(b.company_name || ""),
          country: String(b.country || ""),
          city: String(b.city || ""),
          website: String(b.website || ""),
          email: String(b.email || ""),
          whatsapp: String(b.whatsapp || ""),
          company_domain: b.company_domain || null,
          websiteRead,
        };
      })
    );

    // 2. Analisis dengan Multi-Provider + Auto-Fallback
    const analysis = await analyzeBuyersBatchWithFallback(enrichedBuyers);

    return NextResponse.json({
      results: analysis.results,
      providerUsed: analysis.providerUsed,
      fallbackNotes: analysis.fallbackNotes,
    });
  } catch (err) {
    if (err instanceof AiQuotaExceededError) {
      return NextResponse.json(
        {
          code: "QUOTA_EXCEEDED",
          error: err.message,
          providerErrors: err.providerErrors,
        },
        { status: 429 }
      );
    }

    const msg = err instanceof Error ? err.message : "Gagal menganalisis buyer dengan AI.";
    if (msg.startsWith("AI_NOT_CONFIGURED:")) {
      return NextResponse.json(
        {
          code: "AI_NOT_CONFIGURED",
          error: msg.replace("AI_NOT_CONFIGURED:", "").trim(),
        },
        { status: 503 }
      );
    }

    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
