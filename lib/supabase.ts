import { createClient, SupabaseClient } from "@supabase/supabase-js";
import {
  AiConfidence,
  AiVerdict,
  ALL_PRODUCTS,
  BuyerRecord,
  PipelineStatus,
  SectorName,
} from "./constants";
import {
  extractRootDomain,
  findDuplicateBuyers,
  inferSectorsFromProductTags,
  normalizeCompanyName,
  normalizePhoneDigits,
} from "./deduplication";
import { INITIAL_DEDUPLICATED_BUYERS } from "./seed-data";

const rawSupabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
// Sanitize URL jika user menyalin endpoint '/rest/v1/' dari Supabase Settings
const supabaseUrl = rawSupabaseUrl
  .replace(/\/rest\/v1\/?$/i, "")
  .replace(/\/+$/, "");
const supabaseAnonKey = (
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""
).trim();

export const isSupabaseConfigured =
  Boolean(supabaseUrl) &&
  Boolean(supabaseAnonKey) &&
  !supabaseUrl.includes("your-project-ref.supabase.co") &&
  !supabaseAnonKey.includes("your-supabase-anon-public-key") &&
  supabaseUrl.startsWith("http");

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

const LOCAL_STORAGE_KEY = "b2b_export_crm_buyers_v1";

function getLocalBuyers(): BuyerRecord[] {
  if (typeof window === "undefined") return INITIAL_DEDUPLICATED_BUYERS;
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(
        LOCAL_STORAGE_KEY,
        JSON.stringify(INITIAL_DEDUPLICATED_BUYERS)
      );
      return INITIAL_DEDUPLICATED_BUYERS;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    return INITIAL_DEDUPLICATED_BUYERS;
  } catch {
    return INITIAL_DEDUPLICATED_BUYERS;
  }
}

function saveLocalBuyers(buyers: BuyerRecord[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(buyers));
  } catch (err) {
    console.error("Failed to save to localStorage:", err);
  }
}

export async function fetchAllBuyers(): Promise<BuyerRecord[]> {
  if (supabase) {
    const { data, error } = await supabase
      .from("buyers")
      .select("*")
      .order("updated_at", { ascending: false });

    if (error) {
      throw new Error(error.message);
    }

    return (data || []).map((row) => ({
      ...row,
      sectors: Array.isArray(row.sectors) ? row.sectors : [],
      product_tags: Array.isArray(row.product_tags) ? row.product_tags : [],
    })) as BuyerRecord[];
  }

  return getLocalBuyers();
}

/**
 * Real-time query ke database (atau local fallback) untuk mengecek potensi duplikasi
 * berdasarkan Nama Perusahaan, Website/Email (company_domain), alamat Email, maupun Nomor WhatsApp.
 */
export async function checkBuyerDuplicatesLive(
  input: {
    company_name?: string;
    website?: string;
    email?: string;
    whatsapp?: string;
    excludeId?: string;
  },
  cachedBuyers?: BuyerRecord[]
) {
  const normName = normalizeCompanyName(input.company_name);
  const rootDomain = extractRootDomain(input.website, input.email);
  const cleanEmail = (input.email || "").trim().toLowerCase();
  const phoneDigits = normalizePhoneDigits(input.whatsapp);

  if (!normName && !rootDomain && !cleanEmail && !phoneDigits) {
    return [];
  }

  // Jika menggunakan Supabase, lakukan query langsung ke PostgreSQL agar selalu akurat & real-time
  if (supabase) {
    const orFilters: string[] = [];
    if (normName && normName.length >= 2) {
      // Escape karakter khusus PostgREST filter
      const safeNorm = normName.replace(/[,()*]/g, " ").trim();
      if (safeNorm) {
        orFilters.push(`normalized_name.ilike.%${safeNorm}%`);
        const firstToken = safeNorm.split(" ")[0];
        if (firstToken && firstToken.length >= 4) {
          orFilters.push(`normalized_name.ilike.%${firstToken}%`);
        }
      }
    }
    if (rootDomain) {
      orFilters.push(`company_domain.eq.${rootDomain}`);
    }
    if (cleanEmail) {
      const safeEmail = cleanEmail.replace(/[,()*]/g, "").trim();
      if (safeEmail) {
        orFilters.push(`email.ilike.${safeEmail}`);
      }
    }
    if (phoneDigits && phoneDigits.length >= 6) {
      const lastDigits = phoneDigits.slice(-7);
      orFilters.push(`whatsapp.ilike.%${lastDigits}%`);
    }

    if (orFilters.length > 0) {
      const { data, error } = await supabase
        .from("buyers")
        .select("*")
        .or(orFilters.join(","))
        .limit(15);

      if (!error && data) {
        const combinedPool = [...data] as BuyerRecord[];
        if (cachedBuyers) {
          const seen = new Set(combinedPool.map((b) => b.id));
          for (const b of cachedBuyers) {
            if (!seen.has(b.id)) combinedPool.push(b);
          }
        }
        return findDuplicateBuyers(input, combinedPool);
      }
    }
  }

  const pool = cachedBuyers || getLocalBuyers();
  return findDuplicateBuyers(input, pool);
}

export interface UpsertBuyerInput {
  id?: string;
  company_name: string;
  country: string;
  city: string;
  website: string;
  email: string;
  whatsapp?: string;
  pic_name: string;
  linkedin_url: string;
  social_media: string;
  sectors: SectorName[];
  product_tags: string[];
  pipeline_status: PipelineStatus;
  last_email_at?: string | null;
  ai_verdict?: AiVerdict | null;
  ai_confidence?: AiConfidence | null;
  notes: string;
  created_by: string;
}

/**
 * Menyimpan atau memperbarui 1 record Buyer dengan validasi normalisasi & anti-duplikasi ketat.
 */
export async function saveBuyerRecord(
  input: UpsertBuyerInput
): Promise<{ record: BuyerRecord; action: "created" | "updated" }> {
  const normalized_name = normalizeCompanyName(input.company_name);
  if (!normalized_name) {
    throw new Error("Nama perusahaan tidak valid setelah normalisasi.");
  }

  const company_domain = extractRootDomain(input.website, input.email) || null;
  const cleanEmail = input.email.trim().toLowerCase();
  const inputPhoneDigits = normalizePhoneDigits(input.whatsapp);
  const uniqueTags = Array.from(new Set(input.product_tags));
  const uniqueSectors = inferSectorsFromProductTags(uniqueTags, input.sectors);
  const nowIso = new Date().toISOString();

  if (supabase) {
    // Jika tambah baru (tanpa id), cek multi-variabel (domain, email, nomor WA, atau nama + tanpa kontak berbeda)
    if (!input.id) {
      const orClauses = [`normalized_name.eq.${normalized_name}`];
      if (company_domain) {
        orClauses.push(`company_domain.eq.${company_domain}`);
      }
      if (cleanEmail) {
        const safeEmail = cleanEmail.replace(/[,()*]/g, "").trim();
        if (safeEmail) orClauses.push(`email.ilike.${safeEmail}`);
      }
      if (inputPhoneDigits && inputPhoneDigits.length >= 6) {
        orClauses.push(`whatsapp.ilike.%${inputPhoneDigits.slice(-7)}%`);
      }

      const { data: candidates } = await supabase
        .from("buyers")
        .select("*")
        .or(orClauses.join(","))
        .limit(10);

      if (candidates && candidates.length > 0) {
        const exactMatch = (candidates as BuyerRecord[]).find((row) => {
          const sameDomain = Boolean(
            company_domain && row.company_domain === company_domain
          );
          const sameEmail = Boolean(
            cleanEmail &&
              (row.email || "").trim().toLowerCase() === cleanEmail
          );
          const rowPhoneDigits = normalizePhoneDigits(row.whatsapp);
          const samePhone = Boolean(
            inputPhoneDigits &&
              rowPhoneDigits &&
              inputPhoneDigits === rowPhoneDigits
          );

          if (sameDomain || sameEmail || samePhone) return true;

          // Jika hanya normalized_name yang sama, pastikan BUKAN perusahaan berbeda
          // (jika website, email, atau nomor WA terbukti berbeda, izinkan simpan!)
          if (row.normalized_name === normalized_name) {
            const hasDiffDomain = Boolean(
              company_domain &&
                row.company_domain &&
                company_domain !== row.company_domain
            );
            const hasDiffEmail = Boolean(
              cleanEmail &&
                row.email &&
                row.email.trim().toLowerCase() !== cleanEmail
            );
            const hasDiffPhone = Boolean(
              inputPhoneDigits &&
                rowPhoneDigits &&
                inputPhoneDigits !== rowPhoneDigits
            );
            return !(hasDiffDomain || hasDiffEmail || hasDiffPhone);
          }

          return false;
        });

        if (exactMatch) {
          throw new Error(
            `DUPLICATE_DETECTED: Perusahaan "${exactMatch.company_name}" sudah terdaftar di database dengan Website/Email/WhatsApp atau nama yang sama.`
          );
        }
      }

      const payload: Record<string, unknown> = {
        company_name: input.company_name.trim(),
        normalized_name,
        company_domain,
        country: input.country.trim(),
        city: input.city.trim(),
        website: input.website.trim(),
        email: input.email.trim(),
        whatsapp: (input.whatsapp || "").trim(),
        pic_name: input.pic_name.trim(),
        linkedin_url: input.linkedin_url.trim(),
        social_media: input.social_media.trim(),
        sectors: uniqueSectors,
        product_tags: uniqueTags,
        pipeline_status: input.pipeline_status,
        last_email_at: input.last_email_at || null,
        notes: input.notes.trim(),
        created_by: input.created_by.trim(),
      };

      if (input.ai_verdict !== undefined) {
        payload.ai_verdict = input.ai_verdict;
        payload.ai_confidence =
          input.ai_confidence ??
          (input.ai_verdict === "Sangat Cocok"
            ? "Tinggi"
            : input.ai_verdict === "Cocok"
            ? "Sedang"
            : input.ai_verdict === "Tidak Cocok"
            ? "Tinggi"
            : null);
      }

      let insertRes = await supabase
        .from("buyers")
        .insert([payload])
        .select("*")
        .single();

      // Fallback jika CHECK constraint ai_verdict belum mendukung 'Sangat Cocok'
      if (
        insertRes.error &&
        (insertRes.error.code === "23514" || /ai_verdict/i.test(insertRes.error.message)) &&
        payload.ai_verdict === "Sangat Cocok"
      ) {
        payload.ai_verdict = "Cocok";
        payload.ai_confidence = "Tinggi";
        insertRes = await supabase
          .from("buyers")
          .insert([payload])
          .select("*")
          .single();
      }

      if (insertRes.error) {
        // Fallback retry jika kolom last_email_at / ai_* belum dibuat di Supabase
        if (
          insertRes.error.code === "42703" ||
          /last_email_at|ai_verdict|ai_confidence/i.test(insertRes.error.message)
        ) {
          delete payload.last_email_at;
          delete payload.ai_verdict;
          delete payload.ai_confidence;
          insertRes = await supabase
            .from("buyers")
            .insert([payload])
            .select("*")
            .single();
        }
      }

      if (insertRes.error) {
        if (insertRes.error.code === "23505") {
          throw new Error(
            "DUPLICATE_DETECTED: Constraint Database menolak penyimpanan karena Nama Perusahaan atau Domain sudah terdaftar."
          );
        }
        throw new Error(insertRes.error.message);
      }

      return { record: insertRes.data as BuyerRecord, action: "created" };
    } else {
      const payload: Record<string, unknown> = {
        company_name: input.company_name.trim(),
        normalized_name,
        company_domain,
        country: input.country.trim(),
        city: input.city.trim(),
        website: input.website.trim(),
        email: input.email.trim(),
        whatsapp: (input.whatsapp || "").trim(),
        pic_name: input.pic_name.trim(),
        linkedin_url: input.linkedin_url.trim(),
        social_media: input.social_media.trim(),
        sectors: uniqueSectors,
        product_tags: uniqueTags,
        pipeline_status: input.pipeline_status,
        notes: input.notes.trim(),
        updated_at: nowIso,
      };

      if (input.last_email_at !== undefined) {
        payload.last_email_at = input.last_email_at;
      }
      if (input.ai_verdict !== undefined) {
        payload.ai_verdict = input.ai_verdict;
        payload.ai_confidence =
          input.ai_confidence ??
          (input.ai_verdict === "Sangat Cocok"
            ? "Tinggi"
            : input.ai_verdict === "Cocok"
            ? "Sedang"
            : input.ai_verdict === "Tidak Cocok"
            ? "Tinggi"
            : null);
      }

      let updateRes = await supabase
        .from("buyers")
        .update(payload)
        .eq("id", input.id)
        .select("*")
        .single();

      // Fallback jika CHECK constraint ai_verdict belum mendukung 'Sangat Cocok'
      if (
        updateRes.error &&
        (updateRes.error.code === "23514" || /ai_verdict/i.test(updateRes.error.message)) &&
        payload.ai_verdict === "Sangat Cocok"
      ) {
        payload.ai_verdict = "Cocok";
        payload.ai_confidence = "Tinggi";
        updateRes = await supabase
          .from("buyers")
          .update(payload)
          .eq("id", input.id)
          .select("*")
          .single();
      }

      if (updateRes.error) {
        // Fallback retry jika kolom last_email_at / ai_* belum dibuat di Supabase
        if (
          updateRes.error.code === "42703" ||
          /last_email_at|ai_verdict|ai_confidence/i.test(updateRes.error.message)
        ) {
          delete payload.last_email_at;
          delete payload.ai_verdict;
          delete payload.ai_confidence;
          updateRes = await supabase
            .from("buyers")
            .update(payload)
            .eq("id", input.id)
            .select("*")
            .single();
        }
      }

      if (updateRes.error) {
        if (updateRes.error.code === "23505") {
          throw new Error(
            "DUPLICATE_DETECTED: Perubahan ini bentrok dengan Nama Perusahaan atau Domain buyer lain yang sudah ada."
          );
        }
        throw new Error(updateRes.error.message);
      }

      return { record: updateRes.data as BuyerRecord, action: "updated" };
    }
  }

  // Helper pengecekan multi-variabel untuk mode lokal maupun Supabase
  const isDuplicateBuyer = (b: BuyerRecord) => {
    const sameDomain = Boolean(
      company_domain && b.company_domain === company_domain
    );
    const sameEmail = Boolean(
      cleanEmail && (b.email || "").trim().toLowerCase() === cleanEmail
    );
    const rowPhoneDigits = normalizePhoneDigits(b.whatsapp);
    const samePhone = Boolean(
      inputPhoneDigits && rowPhoneDigits && inputPhoneDigits === rowPhoneDigits
    );
    if (sameDomain || sameEmail || samePhone) return true;

    if (b.normalized_name === normalized_name) {
      const hasDiffDomain = Boolean(
        company_domain && b.company_domain && company_domain !== b.company_domain
      );
      const hasDiffEmail = Boolean(
        cleanEmail && b.email && b.email.trim().toLowerCase() !== cleanEmail
      );
      const hasDiffPhone = Boolean(
        inputPhoneDigits && rowPhoneDigits && inputPhoneDigits !== rowPhoneDigits
      );
      return !(hasDiffDomain || hasDiffEmail || hasDiffPhone);
    }
    return false;
  };

  // Fallback Local Mode
  const current = getLocalBuyers();
  if (!input.id) {
    const duplicate = current.find(isDuplicateBuyer);
    if (duplicate) {
      throw new Error(
        `DUPLICATE_DETECTED: Perusahaan "${duplicate.company_name}" sudah terdaftar di database dengan Website/Email/WhatsApp atau nama yang sama.`
      );
    }

    const newRecord: BuyerRecord = {
      id: crypto.randomUUID(),
      company_name: input.company_name.trim(),
      normalized_name,
      company_domain,
      country: input.country.trim(),
      city: input.city.trim(),
      website: input.website.trim(),
      email: input.email.trim(),
      whatsapp: (input.whatsapp || "").trim(),
      pic_name: input.pic_name.trim(),
      linkedin_url: input.linkedin_url.trim(),
      social_media: input.social_media.trim(),
      sectors: uniqueSectors,
      product_tags: uniqueTags,
      pipeline_status: input.pipeline_status,
      notes: input.notes.trim(),
      created_by: input.created_by.trim(),
      created_at: nowIso,
      updated_at: nowIso,
    };

    const next = [newRecord, ...current];
    saveLocalBuyers(next);
    return { record: newRecord, action: "created" };
  } else {
    const duplicate = current.find(
      (b) => b.id !== input.id && isDuplicateBuyer(b)
    );
    if (duplicate) {
      throw new Error(
        `DUPLICATE_DETECTED: Perubahan ini bentrok dengan "${duplicate.company_name}".`
      );
    }

    let updatedRecord: BuyerRecord | null = null;
    const next = current.map((b) => {
      if (b.id !== input.id) return b;
      updatedRecord = {
        ...b,
        company_name: input.company_name.trim(),
        normalized_name,
        company_domain,
        country: input.country.trim(),
        city: input.city.trim(),
        website: input.website.trim(),
        email: input.email.trim(),
        whatsapp: (input.whatsapp || "").trim(),
        pic_name: input.pic_name.trim(),
        linkedin_url: input.linkedin_url.trim(),
        social_media: input.social_media.trim(),
        sectors: uniqueSectors,
        product_tags: uniqueTags,
        pipeline_status: input.pipeline_status,
        notes: input.notes.trim(),
        updated_at: nowIso,
      };
      return updatedRecord;
    });

    if (!updatedRecord) {
      throw new Error("Data buyer tidak ditemukan.");
    }

    saveLocalBuyers(next);
    return { record: updatedRecord, action: "updated" };
  }
}

/**
 * Menggabungkan (Merge / Upsert) banyak record hasil import Excel ke database.
 * Jika perusahaan sudah ada di database (berdasarkan normalized_name atau company_domain),
 * maka sectors dan product_tags digabungkan tanpa membuat baris ganda!
 */
export async function mergeImportedBuyersToDb(
  importedItems: UpsertBuyerInput[]
): Promise<{
  insertedCount: number;
  mergedWithExistingCount: number;
  allBuyers: BuyerRecord[];
}> {
  const existingBuyers = await fetchAllBuyers();
  const byNormName = new Map<string, BuyerRecord>();
  const byDomain = new Map<string, BuyerRecord>();

  for (const b of existingBuyers) {
    if (b.normalized_name) byNormName.set(b.normalized_name, b);
    if (b.company_domain) byDomain.set(b.company_domain, b);
  }

  let insertedCount = 0;
  let mergedWithExistingCount = 0;
  const nowIso = new Date().toISOString();

  for (const item of importedItems) {
    const normName = normalizeCompanyName(item.company_name);
    if (!normName) continue;

    const domain = extractRootDomain(item.website, item.email) || null;
    const itemEmail = (item.email || "").trim().toLowerCase();
    const itemPhone = normalizePhoneDigits(item.whatsapp);

    // Cari kecocokan berdasarkan Domain dulu, lalu Email/WA, lalu Nama (hanya jika tidak ada kontak berbeda)
    let match = domain ? byDomain.get(domain) : undefined;
    if (!match && itemEmail) {
      match = existingBuyers.find(
        (b) => (b.email || "").trim().toLowerCase() === itemEmail
      );
    }
    if (!match && itemPhone) {
      match = existingBuyers.find(
        (b) => normalizePhoneDigits(b.whatsapp) === itemPhone
      );
    }
    if (!match) {
      const nameCandidate = byNormName.get(normName);
      if (nameCandidate) {
        const hasDiffDomain = Boolean(
          domain &&
            nameCandidate.company_domain &&
            domain !== nameCandidate.company_domain
        );
        const hasDiffEmail = Boolean(
          itemEmail &&
            nameCandidate.email &&
            itemEmail !== nameCandidate.email.trim().toLowerCase()
        );
        const candPhone = normalizePhoneDigits(nameCandidate.whatsapp);
        const hasDiffPhone = Boolean(
          itemPhone && candPhone && itemPhone !== candPhone
        );
        if (!hasDiffDomain && !hasDiffEmail && !hasDiffPhone) {
          match = nameCandidate;
        }
      }
    }

    if (match) {
      // Merge product_tags (hanya pertahankan produk resmi katalog), sectors, dan lengkapi kolom kosong
      const mergedTags = Array.from(
        new Set(
          [...(match.product_tags || []), ...item.product_tags].filter((t) =>
            ALL_PRODUCTS.includes(t)
          )
        )
      );
      const mergedSectors =
        mergedTags.length > 0
          ? inferSectorsFromProductTags(mergedTags, [
              ...(match.sectors || []),
              ...item.sectors,
            ])
          : [];

      const updatedPayload: UpsertBuyerInput = {
        id: match.id,
        company_name: match.company_name || item.company_name,
        country: match.country || item.country,
        city: match.city || item.city,
        website: match.website || item.website,
        email: match.email || item.email,
        whatsapp: match.whatsapp || item.whatsapp || "",
        pic_name: match.pic_name || item.pic_name,
        linkedin_url: match.linkedin_url || item.linkedin_url,
        social_media: match.social_media || item.social_media,
        sectors: mergedSectors,
        product_tags: mergedTags,
        pipeline_status: match.pipeline_status || item.pipeline_status,
        notes: match.notes
          ? match.notes.includes(item.notes)
            ? match.notes
            : `${match.notes} | ${item.notes}`
          : item.notes,
        created_by: match.created_by || item.created_by,
      };

      const { record } = await saveBuyerRecord(updatedPayload);
      byNormName.set(record.normalized_name, record);
      if (record.company_domain) byDomain.set(record.company_domain, record);
      mergedWithExistingCount++;
    } else {
      const { record } = await saveBuyerRecord({
        ...item,
        id: undefined,
      });
      byNormName.set(record.normalized_name, record);
      if (record.company_domain) byDomain.set(record.company_domain, record);
      insertedCount++;
    }
  }

  const allBuyers = await fetchAllBuyers();
  return {
    insertedCount,
    mergedWithExistingCount,
    allBuyers,
  };
}

export async function updateBuyerStatusOrNotes(
  id: string,
  updates: {
    pipeline_status?: PipelineStatus;
    notes?: string;
    last_email_at?: string | null;
  }
): Promise<BuyerRecord> {
  const nowIso = new Date().toISOString();
  const effectiveUpdates: Record<string, unknown> = {
    ...updates,
    updated_at: nowIso,
  };

  // Otomatis catat last_email_at jika status diubah ke outreach dan last_email_at belum ditentukan
  if (
    updates.pipeline_status &&
    [
      "Cold Outreach Sent",
      "Email 2",
      "Email 3",
      "Email 4",
      "Email Diblokir / Ditolak",
    ].includes(updates.pipeline_status) &&
    updates.last_email_at === undefined
  ) {
    effectiveUpdates.last_email_at = nowIso;
  }

  if (supabase) {
    let res = await supabase
      .from("buyers")
      .update(effectiveUpdates)
      .eq("id", id)
      .select("*")
      .single();

    // Fallback jika kolom last_email_at belum ada di tabel Supabase
    if (
      res.error &&
      (res.error.code === "42703" ||
        res.error.message.includes("last_email_at"))
    ) {
      delete effectiveUpdates.last_email_at;
      res = await supabase
        .from("buyers")
        .update(effectiveUpdates)
        .eq("id", id)
        .select("*")
        .single();
    }

    if (res.error) throw new Error(res.error.message);
    return res.data as BuyerRecord;
  }

  const current = getLocalBuyers();
  let updated: BuyerRecord | null = null;
  const next = current.map((b) => {
    if (b.id !== id) return b;
    updated = { ...b, ...effectiveUpdates, updated_at: nowIso } as BuyerRecord;
    return updated;
  });
  if (!updated) throw new Error("Buyer tidak ditemukan");
  saveLocalBuyers(next);
  return updated;
}

export interface AiBuyerAnalysisPayload {
  verdict: AiVerdict;
  confidence: AiConfidence;
  sectors: SectorName[];
  product_tags: string[];
  summary: string;
  reason: string;
  suggested_country?: string;
  suggested_email?: string;
  suggested_whatsapp?: string;
  provider: string;
}

function isAutoImportBoilerplateNote(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (/^Imported dari file /i.test(t)) return true;
  if (/^Merged dari sheet:/i.test(t)) return true;
  if (/^\[AI:[^\]]+\]/i.test(t)) return true;
  return false;
}

function mergeAiNote(
  existingNotes: string,
  previousAiSummary: string | null | undefined,
  summary: string,
  reason: string
): string {
  const cleanAiText = [summary, reason].filter(Boolean).join(" — ").trim();

  // Hapus baris bawaan import ("Imported dari file...", "Merged dari sheet:...") & ringkasan AI sebelumnya
  const prevSummaryNorm = (previousAiSummary || "").trim().toLowerCase();
  const keptLines = (existingNotes || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => {
      if (isAutoImportBoilerplateNote(l)) return false;
      if (prevSummaryNorm && l.toLowerCase() === prevSummaryNorm) return false;
      return true;
    });

  if (keptLines.length === 0) return cleanAiText;
  return `${cleanAiText}\n${keptLines.join("\n")}`;
}

/**
 * Menerapkan hasil analisis AI ke 1 record buyer secara aman:
 * - Membersihkan tag non-produk hasil import (seperti "Sheet1", "Gmaps", "Website", "Instagram").
 * - Tidak menimpa negara/email/whatsapp yang sudah terisi sebelumnya.
 * - Tidak mengubah status buyer yang sudah masuk tahap outreach/nego/deal.
 * - Mengganti catatan bawaan "Imported dari file..." dengan ringkasan singkat perusahaan dari AI.
 * - Fallback otomatis bila kolom ai_* belum dimigrasi di Supabase.
 */
export async function applyAiBuyerAnalysis(
  buyer: BuyerRecord,
  analysis: AiBuyerAnalysisPayload
): Promise<{ record: BuyerRecord; migrationNotice?: string }> {
  const nowIso = new Date().toISOString();

  // Validasi ketat: hanya izinkan produk resmi dari katalog Bumi Sari Lokal / Karaya Living
  const validAiTags = Array.from(
    new Set((analysis.product_tags || []).filter((t) => ALL_PRODUCTS.includes(t)))
  );
  const existingOfficialTags = (buyer.product_tags || []).filter((t) =>
    ALL_PRODUCTS.includes(t)
  );

  let nextTags: string[] = [];
  let nextSectors: SectorName[] = [];

  const isPositiveFit =
    analysis.verdict === "Sangat Cocok" || analysis.verdict === "Cocok";

  if (isPositiveFit && validAiTags.length > 0) {
    nextTags = Array.from(new Set([...existingOfficialTags, ...validAiTags]));
    const validAiSectors = (analysis.sectors || []).filter(
      (s): s is SectorName => s === "Bumi Sari Lokal" || s === "Karaya Living"
    );
    nextSectors = inferSectorsFromProductTags(nextTags, validAiSectors);
  } else {
    // Jika Tidak Cocok atau Perlu Cek Manual: bersihkan tag sampah ("Gmaps", "Website", "Instagram", "Sheet1")
    // Pertahankan hanya jika sebelumnya sudah ada tag produk resmi yang dipilih manual
    nextTags = existingOfficialTags;
    nextSectors =
      nextTags.length > 0 ? inferSectorsFromProductTags(nextTags, []) : [];
  }

  // Hanya ubah pipeline_status jika saat ini masih "New Lead"
  let nextStatus: PipelineStatus = buyer.pipeline_status;
  if (buyer.pipeline_status === "New Lead" && analysis.verdict === "Tidak Cocok") {
    nextStatus = "Tidak Cocok";
  }

  // Hanya lengkapi country / email / whatsapp jika saat ini kosong
  const nextCountry =
    buyer.country && buyer.country.trim()
      ? buyer.country
      : (analysis.suggested_country || "").trim();

  const nextEmail =
    buyer.email && buyer.email.trim()
      ? buyer.email
      : (analysis.suggested_email || "").trim();

  const nextWhatsapp =
    buyer.whatsapp && buyer.whatsapp.trim()
      ? buyer.whatsapp
      : (analysis.suggested_whatsapp || "").trim();

  const nextNotes = mergeAiNote(
    buyer.notes || "",
    buyer.ai_summary,
    analysis.summary,
    analysis.reason
  );

  const fullSummaryText = [analysis.summary, analysis.reason]
    .filter(Boolean)
    .join(" — ")
    .slice(0, 500);

  const updatePayload: Record<string, unknown> = {
    sectors: nextSectors,
    product_tags: nextTags,
    pipeline_status: nextStatus,
    country: nextCountry,
    email: nextEmail,
    whatsapp: nextWhatsapp,
    notes: nextNotes,
    ai_verdict: analysis.verdict,
    ai_confidence: analysis.confidence,
    ai_summary: fullSummaryText,
    ai_checked_at: nowIso,
    ai_provider: analysis.provider,
    updated_at: nowIso,
  };

  if (supabase) {
    let migrationNotice: string | undefined;
    let res = await supabase
      .from("buyers")
      .update(updatePayload)
      .eq("id", buyer.id)
      .select("*")
      .single();

    // Fallback 1: constraint ai_verdict belum mendukung 'Sangat Cocok'
    // Simpan sebagai 'Cocok' + confidence 'Tinggi' (tetap tampil 'Sangat Cocok' di UI!)
    if (
      res.error &&
      (res.error.code === "23514" || /ai_verdict/i.test(res.error.message)) &&
      updatePayload.ai_verdict === "Sangat Cocok"
    ) {
      updatePayload.ai_verdict = "Cocok";
      updatePayload.ai_confidence = "Tinggi";
      res = await supabase
        .from("buyers")
        .update(updatePayload)
        .eq("id", buyer.id)
        .select("*")
        .single();
    }

    // Fallback 2: kolom ai_* belum ditambahkan di Supabase
    if (
      res.error &&
      (res.error.code === "42703" || /ai_(verdict|confidence|summary|checked_at|provider)/i.test(res.error.message))
    ) {
      migrationNotice =
        "Kolom AI di Supabase belum dibuat. Hasil tetap disimpan ke Sektor, Produk, dan Catatan — jalankan SQL migrasi agar badge AI tersimpan permanen.";
      delete updatePayload.ai_verdict;
      delete updatePayload.ai_confidence;
      delete updatePayload.ai_summary;
      delete updatePayload.ai_checked_at;
      delete updatePayload.ai_provider;

      res = await supabase
        .from("buyers")
        .update(updatePayload)
        .eq("id", buyer.id)
        .select("*")
        .single();
    }

    // Fallback 2: constraint status 'Tidak Cocok' belum ditambahkan di Supabase
    if (
      res.error &&
      (res.error.code === "23514" || /pipeline_status/i.test(res.error.message)) &&
      updatePayload.pipeline_status === "Tidak Cocok"
    ) {
      migrationNotice =
        "Status 'Tidak Cocok' belum terdaftar di CHECK constraint Supabase. Sementara dialihkan ke 'Not Interested' — jalankan SQL migrasi di Supabase SQL Editor.";
      updatePayload.pipeline_status = "Not Interested";
      res = await supabase
        .from("buyers")
        .update(updatePayload)
        .eq("id", buyer.id)
        .select("*")
        .single();
    }

    if (res.error) throw new Error(res.error.message);

    // Sertakan metadata AI di memori client meskipun kolom DB belum dimigrasi
    const saved = {
      ...(res.data as BuyerRecord),
      ai_verdict: (res.data as BuyerRecord).ai_verdict ?? analysis.verdict,
      ai_confidence: (res.data as BuyerRecord).ai_confidence ?? analysis.confidence,
      ai_summary: (res.data as BuyerRecord).ai_summary ?? fullSummaryText,
      ai_checked_at: (res.data as BuyerRecord).ai_checked_at ?? nowIso,
      ai_provider: (res.data as BuyerRecord).ai_provider ?? analysis.provider,
    };

    return { record: saved, migrationNotice };
  }

  const current = getLocalBuyers();
  let updated: BuyerRecord | null = null;
  const next = current.map((b) => {
    if (b.id !== buyer.id) return b;
    updated = { ...b, ...updatePayload, updated_at: nowIso } as BuyerRecord;
    return updated;
  });
  if (!updated) throw new Error("Buyer tidak ditemukan");
  saveLocalBuyers(next);
  return { record: updated };
}

export async function deleteBuyerRecord(id: string): Promise<void> {
  if (supabase) {
    const { error } = await supabase.from("buyers").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return;
  }

  const current = getLocalBuyers();
  saveLocalBuyers(current.filter((b) => b.id !== id));
}

export async function deleteAllBuyers(): Promise<void> {
  if (supabase) {
    const { error } = await supabase
      .from("buyers")
      .delete()
      .not("id", "is", null);
    if (error) throw new Error(error.message);
    return;
  }

  saveLocalBuyers([]);
}

// ============================================================================
// SISTEM PERSETUJUAN AKUN TIM (ADMIN APPROVAL / ACC SYSTEM)
// ============================================================================

export type TeamMemberRole = "admin" | "member";
export type TeamMemberStatus = "pending" | "approved" | "rejected";

export interface TeamMemberRecord {
  id: string;
  user_id?: string | null;
  email: string;
  full_name: string;
  role: TeamMemberRole;
  status: TeamMemberStatus;
  created_at: string;
  updated_at: string;
  tableMissing?: boolean;
}

const LOCAL_TEAM_STORAGE_KEY = "b2b_export_crm_team_members_v1";

function getLocalTeamMembers(): TeamMemberRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_TEAM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalTeamMembers(members: TeamMemberRecord[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_TEAM_STORAGE_KEY, JSON.stringify(members));
  } catch {
    // ignore
  }
}

function isTableMissingError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message || "").toLowerCase();
  return (
    error.code === "42P01" ||
    error.code === "42P17" ||
    error.code === "PGRST205" ||
    msg.includes("infinite recursion") ||
    (msg.includes("team_members") &&
      (msg.includes("does not exist") || msg.includes("schema cache")))
  );
}

/**
 * Mengecek atau mendaftarkan user yang baru login/signup ke tabel team_members.
 * - Akun pertama yang terdaftar otomatis menjadi Admin & Approved.
 * - Akun berikutnya otomatis berstatus 'pending' (harus di-ACC oleh Admin).
 */
export async function ensureAndGetTeamMember(params: {
  userId?: string;
  email: string;
  fullName?: string;
  onlyCheckExisting?: boolean;
}): Promise<TeamMemberRecord> {
  const cleanEmail = params.email.trim().toLowerCase();
  const displayName = (params.fullName || cleanEmail.split("@")[0] || "Team").trim();
  const nowIso = new Date().toISOString();

  if (supabase) {
    const { data: existing, error: selectErr } = await supabase
      .from("team_members")
      .select("*")
      .eq("email", cleanEmail)
      .maybeSingle();

    if (selectErr) {
      if (isTableMissingError(selectErr)) {
        return {
          id: "legacy-owner",
          user_id: params.userId || null,
          email: cleanEmail,
          full_name: displayName,
          role: "admin",
          status: "approved",
          created_at: nowIso,
          updated_at: nowIso,
          tableMissing: true,
        };
      }
      throw new Error(selectErr.message);
    }

    if (existing) {
      return existing as TeamMemberRecord;
    }

    // Cek apakah sudah ada admin yang approved di tabel team_members menggunakan RPC SECURITY DEFINER
    // (PENTING: user yang belum di-ACC tidak boleh bisa menghitung/melihat admin lewat SELECT biasa karena RLS membatasi SELECT hanya untuk barisnya sendiri!)
    let hasAdmin = true;
    const { data: hasAdminData, error: rpcAdminErr } = await supabase.rpc(
      "has_any_admin"
    );

    if (!rpcAdminErr && typeof hasAdminData === "boolean") {
      hasAdmin = hasAdminData;
    } else {
      // Fallback jika RPC belum tersedia
      const { count, error: countErr } = await supabase
        .from("team_members")
        .select("id", { count: "exact", head: true })
        .eq("role", "admin")
        .eq("status", "approved");

      if (countErr && isTableMissingError(countErr)) {
        return {
          id: "legacy-owner",
          user_id: params.userId || null,
          email: cleanEmail,
          full_name: displayName,
          role: "admin",
          status: "approved",
          created_at: nowIso,
          updated_at: nowIso,
          tableMissing: true,
        };
      }

      // PENTING: Hanya anggap belum ada admin jika query tidak error DAN benar-benar 0;
      // jika error, anggap hasAdmin = true (fail-closed) agar user baru TIDAK pernah jadi Admin!
      if (!countErr) {
        hasAdmin = (count ?? 0) > 0;
      } else {
        hasAdmin = true;
      }
    }

    const isFirstAdmin = !hasAdmin;

    // Jika sedang mengecek sesi lama (bukan klik Sign Up baru) dan baris sudah tidak ada,
    // berarti akun ini telah dihapus oleh Admin! Jangan re-insert kembali.
    if (params.onlyCheckExisting && !isFirstAdmin) {
      throw new Error("ACCOUNT_DELETED_BY_ADMIN");
    }

    const role: TeamMemberRole = isFirstAdmin ? "admin" : "member";
    const status: TeamMemberStatus = isFirstAdmin ? "approved" : "pending";

    const { data: inserted, error: insertErr } = await supabase
      .from("team_members")
      .insert([
        {
          user_id: params.userId || null,
          email: cleanEmail,
          full_name: displayName,
          role,
          status,
        },
      ])
      .select("*")
      .single();

    if (insertErr) {
      throw new Error(insertErr.message);
    }

    return inserted as TeamMemberRecord;
  }

  // Fallback Local Mode
  const members = getLocalTeamMembers();
  const found = members.find((m) => m.email.toLowerCase() === cleanEmail);
  if (found) return found;

  const hasAdmin = members.some((m) => m.role === "admin" && m.status === "approved");
  if (params.onlyCheckExisting && hasAdmin) {
    throw new Error("ACCOUNT_DELETED_BY_ADMIN");
  }
  const newMember: TeamMemberRecord = {
    id: crypto.randomUUID(),
    user_id: params.userId || null,
    email: cleanEmail,
    full_name: displayName,
    role: hasAdmin ? "member" : "admin",
    status: hasAdmin ? "pending" : "approved",
    created_at: nowIso,
    updated_at: nowIso,
  };
  saveLocalTeamMembers([...members, newMember]);
  return newMember;
}

export async function fetchAllTeamMembers(): Promise<{
  members: TeamMemberRecord[];
  tableMissing: boolean;
}> {
  if (supabase) {
    const { data, error } = await supabase
      .from("team_members")
      .select("*")
      .order("created_at", { ascending: true });

    if (error) {
      if (isTableMissingError(error)) {
        return { members: [], tableMissing: true };
      }
      throw new Error(error.message);
    }

    return { members: (data || []) as TeamMemberRecord[], tableMissing: false };
  }

  return { members: getLocalTeamMembers(), tableMissing: false };
}

export async function updateTeamMemberStatus(
  id: string,
  updates: { status?: TeamMemberStatus; role?: TeamMemberRole }
): Promise<TeamMemberRecord> {
  const nowIso = new Date().toISOString();
  if (supabase) {
    const { data, error } = await supabase
      .from("team_members")
      .update({ ...updates, updated_at: nowIso })
      .eq("id", id)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    return data as TeamMemberRecord;
  }

  const members = getLocalTeamMembers();
  let updated: TeamMemberRecord | null = null;
  const next = members.map((m) => {
    if (m.id !== id) return m;
    updated = { ...m, ...updates, updated_at: nowIso };
    return updated;
  });
  if (!updated) throw new Error("Anggota tim tidak ditemukan.");
  saveLocalTeamMembers(next);
  return updated;
}

export async function preApproveTeamMemberEmail(params: {
  email: string;
  fullName?: string;
  role?: TeamMemberRole;
}): Promise<TeamMemberRecord> {
  const cleanEmail = params.email.trim().toLowerCase();
  const displayName = (params.fullName || cleanEmail.split("@")[0] || "Team").trim();
  const role: TeamMemberRole = params.role || "member";
  const nowIso = new Date().toISOString();

  if (supabase) {
    const { data, error } = await supabase
      .from("team_members")
      .upsert(
        [
          {
            email: cleanEmail,
            full_name: displayName,
            role,
            status: "approved",
            updated_at: nowIso,
          },
        ],
        { onConflict: "email" }
      )
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    return data as TeamMemberRecord;
  }

  const members = getLocalTeamMembers();
  const existing = members.find((m) => m.email.toLowerCase() === cleanEmail);
  if (existing) {
    return updateTeamMemberStatus(existing.id, { status: "approved", role });
  }
  const newMember: TeamMemberRecord = {
    id: crypto.randomUUID(),
    email: cleanEmail,
    full_name: displayName,
    role,
    status: "approved",
    created_at: nowIso,
    updated_at: nowIso,
  };
  saveLocalTeamMembers([...members, newMember]);
  return newMember;
}

export async function deleteTeamMember(
  id: string,
  email?: string
): Promise<void> {
  if (supabase) {
    // 1. Coba hapus permanen dari team_members sekaligus auth.users lewat RPC
    if (email) {
      const { error: rpcErr } = await supabase.rpc(
        "admin_delete_user_account",
        {
          p_member_id: id,
          p_email: email.trim().toLowerCase(),
        }
      );
      if (!rpcErr) {
        return;
      }
    }

    // 2. Fallback hapus dari tabel public.team_members & verifikasi baris terhapus
    const { data: deletedRows, error } = await supabase
      .from("team_members")
      .delete()
      .eq("id", id)
      .select("id");

    if (error) throw new Error(error.message);
    if (!deletedRows || deletedRows.length === 0) {
      throw new Error(
        "Gagal menghapus akun. Pastikan akun Anda berstatus ADMIN dan policy DELETE sudah aktif di Supabase SQL Editor."
      );
    }
    return;
  }

  const members = getLocalTeamMembers();
  saveLocalTeamMembers(members.filter((m) => m.id !== id));
}
