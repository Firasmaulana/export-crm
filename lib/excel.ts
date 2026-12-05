import * as XLSX from "xlsx";
import {
  ALL_PRODUCTS,
  BuyerRecord,
  getBuyerFitLevel,
  PIPELINE_STATUSES,
  PipelineStatus,
  SectorName,
} from "./constants";
import {
  extractRootDomain,
  inferSectorsFromProductTags,
  mapSheetNameToProductAndSector,
  normalizeCompanyName,
  normalizePhoneDigits,
} from "./deduplication";
import { UpsertBuyerInput } from "./supabase";

export interface SheetSummary {
  sheetName: string;
  mappedProductTag: string | null;
  mappedSector: SectorName | null;
  rowCount: number;
}

export interface DeduplicatedPreviewItem extends UpsertBuyerInput {
  normalized_name: string;
  company_domain: string | null;
  sourceSheets: string[];
}

export interface ExcelParseReport {
  fileName: string;
  totalRawRows: number;
  uniqueCompaniesCount: number;
  duplicateRowsMergedCount: number;
  sheetsProcessed: SheetSummary[];
  items: DeduplicatedPreviewItem[];
}

/**
 * Mengembalikan objek Date untuk hari Senin pukul 00:00:00.000 pada minggu dari tanggal acuan.
 * Menggunakan sistem kalender ISO (Senin = awal minggu).
 */
export function getMondayOfWeek(referenceDate: Date = new Date()): Date {
  const d = new Date(referenceDate);
  const day = d.getDay(); // 0 = Minggu, 1 = Senin, ..., 6 = Sabtu
  const diffToMonday = (day + 6) % 7; // Senin = 0, Selasa = 1, ..., Minggu = 6
  d.setDate(d.getDate() - diffToMonday);
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Mendapatkan rentang waktu mingguan berbasis hari Senin:
 * - 'current_week': Sejak hari Senin minggu ini (00:00) hingga sekarang
 * - 'previous_week': 1 minggu penuh ke belakang (Senin minggu lalu 00:00 s/d Minggu 23:59:59)
 * - 'last_7_days_from_monday': Sejak Senin minggu lalu hingga sekarang (jika hari ini Senin pagi)
 */
export function getMondayWeekRange(
  mode: "current_week" | "previous_week",
  now: Date = new Date()
): { start: Date; end: Date; label: string; fileTag: string } {
  const currentMonday = getMondayOfWeek(now);

  const fmt = (dt: Date) =>
    dt.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

  const isoDate = (dt: Date) => {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const day = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };

  if (mode === "current_week") {
    return {
      start: currentMonday,
      end: now,
      label: `Sejak Senin, ${fmt(currentMonday)}`,
      fileTag: `Sejak_Senin_${isoDate(currentMonday)}`,
    };
  }

  // mode === 'previous_week': Senin minggu lalu s/d Minggu sebelum Senin ini
  const prevMonday = new Date(currentMonday);
  prevMonday.setDate(prevMonday.getDate() - 7);
  prevMonday.setHours(0, 0, 0, 0);

  const prevSunday = new Date(currentMonday);
  prevSunday.setMilliseconds(-1); // Minggu 23:59:59.999

  return {
    start: prevMonday,
    end: prevSunday,
    label: `Senin, ${fmt(prevMonday)} – Minggu, ${fmt(prevSunday)}`,
    fileTag: `Minggu_Lalu_${isoDate(prevMonday)}_sd_${isoDate(prevSunday)}`,
  };
}

/**
 * Memfilter daftar buyer yang baru ditambahkan (created_at) atau diperbarui (updated_at)
 * dalam rentang mingguan per hari Senin.
 */
export function filterBuyersByMondayRange(
  buyers: BuyerRecord[],
  mode: "current_week" | "previous_week",
  matchField: "created_at" | "created_or_updated" = "created_at"
): BuyerRecord[] {
  const { start, end } = getMondayWeekRange(mode);
  const startMs = start.getTime();
  const endMs = end.getTime();

  return buyers.filter((b) => {
    const createdMs = b.created_at ? new Date(b.created_at).getTime() : 0;
    const updatedMs = b.updated_at ? new Date(b.updated_at).getTime() : 0;

    if (matchField === "created_at") {
      return createdMs >= startMs && createdMs <= endMs;
    }
    return (
      (createdMs >= startMs && createdMs <= endMs) ||
      (updatedMs >= startMs && updatedMs <= endMs)
    );
  });
}

function getColumnValue(
  row: Record<string, unknown>,
  candidateKeys: string[]
): string {
  const rowKeys = Object.keys(row);
  for (const candidate of candidateKeys) {
    const exactMatch = rowKeys.find(
      (k) => k.trim().toLowerCase() === candidate.toLowerCase()
    );
    if (exactMatch && row[exactMatch] != null) {
      const val = String(row[exactMatch]).trim();
      if (val) return val;
    }
  }
  for (const candidate of candidateKeys) {
    const partialMatch = rowKeys.find((k) =>
      k.trim().toLowerCase().includes(candidate.toLowerCase())
    );
    if (partialMatch && row[partialMatch] != null) {
      const val = String(row[partialMatch]).trim();
      if (val) return val;
    }
  }
  return "";
}

function inferPicFromLinkedIn(linkedinUrl: string): string {
  if (!linkedinUrl) return "";
  try {
    const match = linkedinUrl.match(/linkedin\.com\/in\/([^/?#]+)/i);
    if (!match || !match[1]) return "";
    const decoded = decodeURIComponent(match[1]);
    const parts = decoded
      .split("-")
      .filter((p) => p && !/^[0-9a-f]{5,}$/i.test(p) && !/^\d+$/.test(p));
    if (parts.length === 0) return "";
    return parts
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
      .join(" ");
  } catch {
    return "";
  }
}

/**
 * Melakukan normalisasi string status pipeline dari berbagai variasi teks di file Excel.
 */
export function normalizePipelineStatus(
  raw: string | undefined | null
): PipelineStatus {
  if (!raw) return "New Lead";
  const trimmed = String(raw).trim();
  const lower = trimmed.toLowerCase();

  for (const st of PIPELINE_STATUSES) {
    if (st.value.toLowerCase() === lower || st.label.toLowerCase() === lower) {
      return st.value;
    }
  }

  if (/email\s*(?:ke-?|#)?\s*4|follow[\s-]*up\s*4/i.test(trimmed)) return "Email 4";
  if (/email\s*(?:ke-?|#)?\s*3|follow[\s-]*up\s*3/i.test(trimmed)) return "Email 3";
  if (/email\s*(?:ke-?|#)?\s*2|follow[\s-]*up\s*2/i.test(trimmed)) return "Email 2";
  if (/cold|outreach|email\s*(?:ke-?|#)?\s*1/i.test(trimmed)) return "Cold Outreach Sent";
  if (/sample/i.test(trimmed)) return "Sample Requested";
  if (/nego/i.test(trimmed)) return "Negotiation";
  if (/deal|active|closing|won/i.test(trimmed)) return "Deal / Active Buyer";
  if (/tidak\s*cocok|not\s*a?\s*fit|irrelevant|bukan\s*target/i.test(trimmed)) {
    return "Tidak Cocok";
  }
  if (/blokir|bounce|block|tolak|reject|failed|mailer-daemon/i.test(trimmed)) {
    return "Email Diblokir / Ditolak";
  }
  if (/not\s*interested|tidak\s*tertarik|lost/i.test(trimmed)) return "Not Interested";
  if (/visited|booth/i.test(trimmed)) return "Cold Outreach Sent";

  return "New Lead";
}

export function parseAndDeduplicateExcelBuffer(
  arrayBuffer: ArrayBuffer,
  fileName: string,
  currentUserEmail: string,
  customSheetMapping?: Record<
    string,
    { productTag: string; sector: SectorName }
  >
): ExcelParseReport {
  const workbook = XLSX.read(arrayBuffer, { type: "array" });

  const sheetsProcessed: SheetSummary[] = [];
  const byNormName = new Map<string, DeduplicatedPreviewItem>();
  const byDomain = new Map<string, DeduplicatedPreviewItem>();

  let totalRawRows = 0;
  let duplicateRowsMergedCount = 0;

  for (const sheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) continue;

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
      defval: "",
    });

    const mapping =
      customSheetMapping?.[sheetName] ||
      mapSheetNameToProductAndSector(sheetName);

    let validRowsInSheet = 0;

    for (const row of rows) {
      const companyName = getColumnValue(row, [
        "Nama Perusahaan",
        "Company Name",
        "Company",
        "Perusahaan",
        "Buyer",
      ]);

      if (!companyName) continue;

      const normalized_name = normalizeCompanyName(companyName);
      if (!normalized_name) continue;

      validRowsInSheet++;
      totalRawRows++;

      const country = getColumnValue(row, ["Negara", "Country"]);
      const city = getColumnValue(row, ["Kota", "City"]);
      const website = getColumnValue(row, ["Website", "Web", "URL"]);
      const email = getColumnValue(row, ["Email", "E-mail", "Mail"]);
      const whatsapp = getColumnValue(row, [
        "WhatsApp",
        "Whatsapp",
        "WA",
        "No WA",
        "No. WA",
        "Phone",
        "Telepon",
        "Telp",
        "Mobile",
      ]);
      const linkedin_url = getColumnValue(row, [
        "Linked in",
        "LinkedIn",
        "LinkedIn URL",
      ]);
      const rawPic = getColumnValue(row, [
        "PIC",
        "PIC Name",
        "Contact Person",
        "Nama PIC",
      ]);
      const pic_name = rawPic || inferPicFromLinkedIn(linkedin_url);
      const social_media = getColumnValue(row, [
        "Social Media",
        "Instagram",
        "Social",
      ]);
      const rawStatus = getColumnValue(row, [
        "Status",
        "Pipeline Status",
        "Pipeline",
      ]);
      const rawNotes = getColumnValue(row, ["Notes", "Catatan", "Keterangan"]);

      const explicitTagsStr = getColumnValue(row, [
        "Product Tags",
        "Produk",
        "Tags",
      ]);
      const explicitSectorsStr = getColumnValue(row, ["Sectors", "Sektor"]);

      // Hanya masukkan tag produk yang benar-benar termasuk katalog resmi Bumi Sari Lokal / Karaya Living
      // (abaikan deskripsi produk umum bawaan file Excel seperti "Batik", "Jewelry", "Furniture", dll.)
      const officialByLower = new Map(
        ALL_PRODUCTS.map((p) => [p.toLowerCase(), p])
      );
      const parsedExplicitTags = explicitTagsStr
        ? explicitTagsStr
            .split(/[,;]/)
            .map((t) => officialByLower.get(t.trim().toLowerCase()))
            .filter((t): t is string => Boolean(t))
        : [];

      const rowTags =
        parsedExplicitTags.length > 0
          ? parsedExplicitTags
          : mapping.productTag
          ? [mapping.productTag]
          : [];

      const rowSectors: SectorName[] = explicitSectorsStr
        ? (explicitSectorsStr
            .split(/[,;]/)
            .map((s) => s.trim())
            .filter(
              (s) => s === "Bumi Sari Lokal" || s === "Karaya Living"
            ) as SectorName[])
        : mapping.sector
        ? [mapping.sector]
        : [];

      const company_domain = extractRootDomain(website, email) || null;
      const cleanEmail = email.trim().toLowerCase();
      const phoneDigits = normalizePhoneDigits(whatsapp);

      let existing = company_domain ? byDomain.get(company_domain) : undefined;
      if (!existing && cleanEmail) {
        existing = Array.from(byNormName.values()).find(
          (item) => (item.email || "").trim().toLowerCase() === cleanEmail
        );
      }
      if (!existing && phoneDigits) {
        existing = Array.from(byNormName.values()).find(
          (item) => normalizePhoneDigits(item.whatsapp) === phoneDigits
        );
      }
      if (!existing) {
        const nameCandidate = byNormName.get(normalized_name);
        if (nameCandidate) {
          const hasDiffDomain = Boolean(
            company_domain &&
              nameCandidate.company_domain &&
              company_domain !== nameCandidate.company_domain
          );
          const hasDiffEmail = Boolean(
            cleanEmail &&
              nameCandidate.email &&
              cleanEmail !== nameCandidate.email.trim().toLowerCase()
          );
          const candPhone = normalizePhoneDigits(nameCandidate.whatsapp);
          const hasDiffPhone = Boolean(
            phoneDigits && candPhone && phoneDigits !== candPhone
          );
          if (!hasDiffDomain && !hasDiffEmail && !hasDiffPhone) {
            existing = nameCandidate;
          }
        }
      }

      if (existing) {
        duplicateRowsMergedCount++;
        existing.product_tags = Array.from(
          new Set([...existing.product_tags, ...rowTags])
        );
        existing.sectors = inferSectorsFromProductTags(existing.product_tags, [
          ...existing.sectors,
          ...rowSectors,
        ]);
        if (!existing.sourceSheets.includes(sheetName)) {
          existing.sourceSheets.push(sheetName);
        }
        if (!existing.country && country) existing.country = country;
        if (!existing.city && city) existing.city = city;
        if (!existing.website && website) existing.website = website;
        if (!existing.email && email) existing.email = email;
        if (!existing.whatsapp && whatsapp) existing.whatsapp = whatsapp;
        if (!existing.pic_name && pic_name) existing.pic_name = pic_name;
        if (!existing.linkedin_url && linkedin_url)
          existing.linkedin_url = linkedin_url;
        if (!existing.social_media && social_media)
          existing.social_media = social_media;
        if (!existing.company_domain && company_domain) {
          existing.company_domain = company_domain;
          byDomain.set(company_domain, existing);
        }
        if (rawNotes) {
          existing.notes = existing.notes
            ? `${existing.notes} — ${rawNotes}`
            : rawNotes;
        }
      } else {
        const pipeline_status: PipelineStatus = normalizePipelineStatus(rawStatus);

        const newItem: DeduplicatedPreviewItem = {
          company_name: companyName,
          normalized_name,
          company_domain,
          country,
          city,
          website,
          email,
          whatsapp,
          pic_name,
          linkedin_url,
          social_media,
          sectors: inferSectorsFromProductTags(rowTags, rowSectors),
          product_tags: Array.from(new Set(rowTags)),
          pipeline_status,
          notes: rawNotes || "",
          created_by: currentUserEmail || "import@bumisarilokal.com",
          sourceSheets: [sheetName],
        };

        byNormName.set(normalized_name, newItem);
        if (company_domain) {
          byDomain.set(company_domain, newItem);
        }
      }
    }

    sheetsProcessed.push({
      sheetName,
      mappedProductTag: mapping.productTag,
      mappedSector: mapping.sector,
      rowCount: validRowsInSheet,
    });
  }

  const items = Array.from(new Set(byNormName.values()));

  return {
    fileName,
    totalRawRows,
    uniqueCompaniesCount: items.length,
    duplicateRowsMergedCount,
    sheetsProcessed,
    items,
  };
}

/**
 * Mengekspor daftar buyer ke dalam file .xlsx
 */
export function exportBuyersToExcel(
  buyers: BuyerRecord[],
  filenamePrefix = "B2B_Export_CRM_Buyers",
  sheetTitle = "Buyers Data"
) {
  const rows = buyers.map((b, idx) => ({
    No: idx + 1,
    "Nama Perusahaan": b.company_name,
    "Normalized Name": b.normalized_name,
    "Company Domain": b.company_domain || "",
    Negara: b.country,
    Kota: b.city,
    Sektor: (b.sectors || []).join(", "),
    "Product Tags": (b.product_tags || []).join(", "),
    "Pipeline Status": b.pipeline_status,
    Kecocokan: getBuyerFitLevel(b) || "",
    "Terakhir Di-email": b.last_email_at
      ? new Date(b.last_email_at).toLocaleString("id-ID")
      : "",
    PIC: b.pic_name,
    Email: b.email,
    WhatsApp: b.whatsapp || "",
    Website: b.website,
    "Linked in": b.linkedin_url,
    "Social Media": b.social_media,
    Notes: b.notes,
    "Created By": b.created_by,
    "Created At": b.created_at
      ? new Date(b.created_at).toLocaleString("id-ID")
      : "",
    "Updated At": b.updated_at
      ? new Date(b.updated_at).toLocaleString("id-ID")
      : "",
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);

  worksheet["!cols"] = [
    { wch: 5 }, // No
    { wch: 36 }, // Nama Perusahaan
    { wch: 28 }, // Normalized Name
    { wch: 24 }, // Company Domain
    { wch: 16 }, // Negara
    { wch: 18 }, // Kota
    { wch: 28 }, // Sektor
    { wch: 48 }, // Product Tags
    { wch: 22 }, // Pipeline Status
    { wch: 16 }, // Kecocokan
    { wch: 22 }, // Terakhir Di-email
    { wch: 22 }, // PIC
    { wch: 30 }, // Email
    { wch: 20 }, // WhatsApp
    { wch: 34 }, // Website
    { wch: 42 }, // Linked in
    { wch: 20 }, // Social Media
    { wch: 45 }, // Notes
    { wch: 24 }, // Created By
    { wch: 20 }, // Created At
    { wch: 20 }, // Updated At
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    worksheet,
    sheetTitle.slice(0, 31)
  );

  const dateStr = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `${filenamePrefix}_${dateStr}.xlsx`);
}
