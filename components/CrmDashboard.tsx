"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ALL_PRODUCTS,
  BUMI_SARI_PRODUCTS,
  BuyerRecord,
  FIT_LEVEL_META,
  getBuyerFitLevel,
  KARAYA_LIVING_PRODUCTS,
  PIPELINE_STATUSES,
  PipelineStatus,
  SECTORS,
} from "@/lib/constants";
import { inferSectorsFromProductTags } from "@/lib/deduplication";
import {
  applyAiBuyerAnalysis,
  deleteAllBuyers,
  deleteBuyerRecord,
  fetchAllBuyers,
  fetchAllTeamMembers,
  supabase,
  updateBuyerStatusOrNotes,
} from "@/lib/supabase";
import { AiAnalysisOutputItem } from "@/lib/ai-providers";
import {
  exportBuyersToExcel,
  filterBuyersByMondayRange,
  getMondayWeekRange,
} from "@/lib/excel";
import { getBuyerOutreachTiming } from "@/lib/outreach-timing";
import { AuthenticatedUser } from "./AuthGate";
import AiScreeningModal from "./AiScreeningModal";
import AnalyticsCards from "./AnalyticsCards";
import BuyerDetailDrawer from "./BuyerDetailDrawer";
import BuyerFormModal from "./BuyerFormModal";
import ExcelImportModal from "./ExcelImportModal";
import LustroSelect, { LustroSelectOption } from "./LustroSelect";
import SetupGuideModal from "./SetupGuideModal";
import TeamApprovalModal from "./TeamApprovalModal";
import {
  ArrowUpDown,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Globe,
  Layers,
  Linkedin,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  Package,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Target,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";

/**
 * Memeriksa apakah data buyer sudah diverifikasi sektor & produknya secara resmi.
 * Hanya menganggap terverifikasi jika memiliki sektor valid DAN minimal 1 produk resmi
 * dari katalog Bumi Sari Lokal / Karaya Living (mengabaikan "Sheet1", "Gmaps", "Website", "Instagram", dll.).
 */
export function isBuyerSectorsAndProductsVerified(b: BuyerRecord): boolean {
  if (!b.sectors || b.sectors.length === 0) return false;
  const hasValidSector = b.sectors.some(
    (s) => s === "Bumi Sari Lokal" || s === "Karaya Living"
  );
  if (!hasValidSector) return false;

  if (!b.product_tags || b.product_tags.length === 0) return false;

  return b.product_tags.some((tag) => ALL_PRODUCTS.includes(tag));
}

/**
 * Memformat waktu terakhir kali buyer di-email menjadi teks yang ramah dibaca.
 */
export function formatLastEmailTime(
  isoString: string | null | undefined
): string {
  if (!isoString) return "Belum di-email";
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return "Belum di-email";

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  const timeStr = date.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });

  if (diffHours < 1) {
    const diffMins = Math.max(1, Math.floor(diffMs / (1000 * 60)));
    return `${diffMins} mnt lalu`;
  }
  if (diffHours < 24 && date.getDate() === now.getDate()) {
    return `Hari ini, ${timeStr}`;
  }
  if (
    diffDays === 1 ||
    (diffHours < 48 && date.getDate() === now.getDate() - 1)
  ) {
    return `Kemarin, ${timeStr}`;
  }
  if (diffDays < 7) {
    return `${diffDays} hari lalu`;
  }
  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
  });
}

type WorkflowTab = "ALL" | "READY" | "UNCHECKED" | "FOLLOWUP" | "DEAL" | "ARCHIVE";
type SortOption = "TARGET" | "NEWEST" | "NAME_ASC" | "COUNTRY_ASC" | "LAST_EMAIL";

const FOLLOWUP_STATUSES = new Set<PipelineStatus>([
  "Cold Outreach Sent",
  "Email 2",
  "Email 3",
  "Email 4",
  "Sample Requested",
  "Negotiation",
  "Visited Booth / Warm",
]);

const ARCHIVE_STATUSES = new Set<PipelineStatus>([
  "Tidak Cocok",
  "Not Interested",
  "Email Diblokir / Ditolak",
]);

function getPaginationNumbers(
  current: number,
  total: number
): (number | "...")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: (number | "...")[] = [1];
  if (current > 3) pages.push("...");
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let p = start; p <= end; p++) {
    pages.push(p);
  }
  if (current < total - 2) pages.push("...");
  pages.push(total);
  return pages;
}

interface CrmDashboardProps {
  user: AuthenticatedUser;
  onSignOut: () => void;
}

export default function CrmDashboard({ user, onSignOut }: CrmDashboardProps) {
  const [buyers, setBuyers] = useState<BuyerRecord[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Filter, Workflow Tab, Sort & Pagination States
  const [activeTab, setActiveTab] = useState<WorkflowTab>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSector, setSelectedSector] = useState<string>("ALL");
  const [selectedProductTag, setSelectedProductTag] = useState<string>("ALL");
  const [selectedCountry, setSelectedCountry] = useState<string>("ALL");
  const [selectedStatus, setSelectedStatus] = useState<string>("ALL");
  const [selectedFitLevel, setSelectedFitLevel] = useState<string>("ALL");
  const [selectedSendWindow, setSelectedSendWindow] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<SortOption>("TARGET");
  const [nowDate, setNowDate] = useState<Date>(() => new Date());
  const [selectedTimeRange, setSelectedTimeRange] = useState<
    "ALL" | "CURRENT_MONDAY" | "PREVIOUS_MONDAY"
  >("ALL");
  const [showTargetQueueOnly, setShowTargetQueueOnly] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [detailBuyerId, setDetailBuyerId] = useState<string | null>(null);
  const [outreachConfirmBuyer, setOutreachConfirmBuyer] =
    useState<BuyerRecord | null>(null);

  // Modal States
  const [isBuyerModalOpen, setIsBuyerModalOpen] = useState(false);
  const [editingBuyer, setEditingBuyer] = useState<BuyerRecord | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [aiCheckingBuyerId, setAiCheckingBuyerId] = useState<string | null>(null);
  const [isSetupModalOpen, setIsSetupModalOpen] = useState(false);
  const [isTeamModalOpen, setIsTeamModalOpen] = useState(false);
  const [pendingTeamCount, setPendingTeamCount] = useState(0);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const loadBuyers = async () => {
    try {
      const data = await fetchAllBuyers();
      setBuyers(data);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Gagal memuat data buyer."
      );
    }
  };

  const loadPendingTeamCount = async () => {
    try {
      const res = await fetchAllTeamMembers();
      const pending = res.members.filter((m) => m.status === "pending").length;
      setPendingTeamCount((prev) => {
        if (pending > prev && user.role === "admin") {
          showToast(
            `Ada ${pending} permintaan akun baru menunggu ACC Anda (klik ikon tim di kanan atas).`
          );
        }
        return pending;
      });
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const clockTimer = setInterval(() => {
      setNowDate(new Date());
    }, 60_000);
    return () => clearInterval(clockTimer);
  }, []);

  useEffect(() => {
    loadBuyers();
    loadPendingTeamCount();

    // Sinkronisasi otomatis lintas perangkat (Realtime WebSocket + Fallback Polling + Tab Focus)
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        loadBuyers();
        loadPendingTeamCount();
      }
    };
    window.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleVisibility);

    // Fallback polling ringan tiap 4 detik agar tetap real-time meskipun Supabase Replication belum dinyalakan
    const pollingTimer = setInterval(() => {
      if (document.visibilityState === "visible") {
        loadPendingTeamCount();
        loadBuyers();
      }
    }, 4000);

    let channel: ReturnType<NonNullable<typeof supabase>["channel"]> | null =
      null;
    if (supabase) {
      channel = supabase
        .channel("crm-realtime-sync")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "buyers" },
          () => {
            loadBuyers();
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "team_members" },
          () => {
            loadPendingTeamCount();
          }
        )
        .subscribe();
    }

    return () => {
      clearInterval(pollingTimer);
      window.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleVisibility);
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
    };
  }, []);

  // Deduplikasi negara case-insensitive ("egypt" & "Egypt" -> "Egypt") + jumlah perusahaan per negara
  const uniqueCountries = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    for (const b of buyers) {
      const raw = (b.country || "").trim();
      if (!raw) continue;
      const key = raw.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        // Utamakan penulisan berhuruf kapital di awal (misal "Egypt" daripada "egypt")
        if (
          existing.label[0] === existing.label[0].toLowerCase() &&
          raw[0] === raw[0].toUpperCase()
        ) {
          existing.label = raw;
        }
      } else {
        const pretty =
          raw === raw.toLowerCase()
            ? raw.replace(/\b\w/g, (ch) => ch.toUpperCase())
            : raw;
        map.set(key, { label: pretty, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.label.localeCompare(b.label)
    );
  }, [buyers]);

  // Hitung data mingguan (per hari Senin)
  const currentMondayInfo = useMemo(
    () => getMondayWeekRange("current_week"),
    []
  );
  const previousMondayInfo = useMemo(
    () => getMondayWeekRange("previous_week"),
    []
  );

  const currentWeekBuyers = useMemo(
    () => filterBuyersByMondayRange(buyers, "current_week", "created_at"),
    [buyers]
  );

  const previousWeekBuyers = useMemo(
    () => filterBuyersByMondayRange(buyers, "previous_week", "created_at"),
    [buyers]
  );

  // Outreach Tracker Mingguan (Target 25 / minggu, dihitung per hari Senin)
  // Menghitung buyer yang sudah diproses outreach (bukan New Lead dan bukan Tidak Cocok) sejak hari Senin minggu ini
  const weeklySentBuyers = useMemo(() => {
    return buyers.filter((b) => {
      if (
        b.pipeline_status === "New Lead" ||
        b.pipeline_status === "Tidak Cocok"
      ) {
        return false;
      }
      const dateToCheck = b.last_email_at
        ? new Date(b.last_email_at)
        : b.updated_at
        ? new Date(b.updated_at)
        : new Date(b.created_at);
      if (isNaN(dateToCheck.getTime())) return false;
      // Perhitungan mingguan berbasis hari Senin pukul 00:00:00
      if (dateToCheck < currentMondayInfo.start) {
        return false;
      }
      if (selectedCountry !== "ALL") {
        if (
          (b.country || "").trim().toLowerCase() !==
          selectedCountry.toLowerCase()
        ) {
          return false;
        }
      }
      return true;
    });
  }, [buyers, currentMondayInfo, selectedCountry]);

  const weeklySentCount = weeklySentBuyers.length;

  // Jumlah New Lead yang belum diverifikasi produknya & belum dicek AI
  const uncheckedAiCount = useMemo(
    () =>
      buyers.filter(
        (b) =>
          b.pipeline_status === "New Lead" &&
          !isBuyerSectorsAndProductsVerified(b) &&
          !b.ai_checked_at
      ).length,
    [buyers]
  );

  // Antrean Target 25 New Lead (Dynamic Weekly Outreach Focus)
  // Memprioritaskan 25 data New Lead teratas yang SUDAH DICEK (email valid & sektor/produk terverifikasi)
  const targetQueue = useMemo(() => {
    return buyers
      .filter((b) => {
        if (b.pipeline_status !== "New Lead") return false;
        // 1. Wajib memiliki email
        const hasEmail = Boolean(b.email && b.email.trim().includes("@"));
        if (!hasEmail) return false;

        // 2. Wajib sudah dicek Sektor & Produknya (bukan kosong atau sekadar "Sheet1" / file import)
        if (!isBuyerSectorsAndProductsVerified(b)) return false;

        // 3. Ikuti filter negara jika aktif (misal "Egypt")
        if (selectedCountry !== "ALL") {
          if (
            (b.country || "").trim().toLowerCase() !==
            selectedCountry.toLowerCase()
          ) {
            return false;
          }
        }

        // 4. Ikuti filter sektor jika aktif
        if (selectedSector === "Bumi Sari Lokal") {
          if (!b.sectors?.includes("Bumi Sari Lokal")) return false;
        } else if (selectedSector === "Karaya Living") {
          if (!b.sectors?.includes("Karaya Living")) return false;
        } else if (selectedSector === "CROSS_SECTOR") {
          if (
            !(
              b.sectors?.includes("Bumi Sari Lokal") &&
              b.sectors?.includes("Karaya Living")
            )
          ) {
            return false;
          }
        }

        // 5. Ikuti filter tag produk jika aktif
        if (selectedProductTag !== "ALL") {
          if (!b.product_tags?.includes(selectedProductTag)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        const score = (rec: BuyerRecord) => {
          const fit = getBuyerFitLevel(rec);
          if (fit === "Sangat Cocok") return 0;
          if (fit === "Cocok") return 1;
          return 2;
        };
        return score(a) - score(b);
      })
      .slice(0, 25);
  }, [buyers, selectedCountry, selectedSector, selectedProductTag]);

  const targetQueueMap = useMemo(() => {
    const map = new Map<string, number>();
    targetQueue.forEach((b, idx) => {
      map.set(b.id, idx + 1);
    });
    return map;
  }, [targetQueue]);

  // Hitung jumlah tiap Tab Alur Kerja secara cepat (O(N))
  const tabCounts = useMemo(() => {
    const counts: Record<WorkflowTab, number> = {
      ALL: buyers.length,
      READY: 0,
      UNCHECKED: 0,
      FOLLOWUP: 0,
      DEAL: 0,
      ARCHIVE: 0,
    };
    for (const b of buyers) {
      if (b.pipeline_status === "New Lead") {
        if (isBuyerSectorsAndProductsVerified(b)) counts.READY++;
        else counts.UNCHECKED++;
      } else if (b.pipeline_status === "Deal / Active Buyer") {
        counts.DEAL++;
      } else if (ARCHIVE_STATUSES.has(b.pipeline_status)) {
        counts.ARCHIVE++;
      } else if (FOLLOWUP_STATUSES.has(b.pipeline_status)) {
        counts.FOLLOWUP++;
      }
    }
    return counts;
  }, [buyers]);

  const filteredBuyers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    // Mode Antrean Target: langsung tampilkan 25 data target
    if (showTargetQueueOnly) {
      if (!q) return targetQueue;
      return targetQueue.filter((b) => {
        const haystack = [
          b.company_name,
          b.normalized_name,
          b.company_domain || "",
          b.country,
          b.city,
          b.pic_name,
          b.email,
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      });
    }

    let basePool = buyers;
    if (selectedTimeRange === "CURRENT_MONDAY") {
      basePool = currentWeekBuyers;
    } else if (selectedTimeRange === "PREVIOUS_MONDAY") {
      basePool = previousWeekBuyers;
    }

    const results = basePool.filter((b) => {
      // Filter berdasarkan Tab Alur Kerja
      if (activeTab === "READY") {
        if (
          b.pipeline_status !== "New Lead" ||
          !isBuyerSectorsAndProductsVerified(b)
        ) {
          return false;
        }
      } else if (activeTab === "UNCHECKED") {
        if (
          b.pipeline_status !== "New Lead" ||
          isBuyerSectorsAndProductsVerified(b)
        ) {
          return false;
        }
      } else if (activeTab === "FOLLOWUP") {
        if (!FOLLOWUP_STATUSES.has(b.pipeline_status)) return false;
      } else if (activeTab === "DEAL") {
        if (b.pipeline_status !== "Deal / Active Buyer") return false;
      } else if (activeTab === "ARCHIVE") {
        if (!ARCHIVE_STATUSES.has(b.pipeline_status)) return false;
      }

      if (selectedSector === "Bumi Sari Lokal") {
        if (!b.sectors?.includes("Bumi Sari Lokal")) return false;
      } else if (selectedSector === "Karaya Living") {
        if (!b.sectors?.includes("Karaya Living")) return false;
      } else if (selectedSector === "CROSS_SECTOR") {
        if (
          !(
            b.sectors?.includes("Bumi Sari Lokal") &&
            b.sectors?.includes("Karaya Living")
          )
        ) {
          return false;
        }
      }

      if (selectedProductTag !== "ALL") {
        if (!b.product_tags?.includes(selectedProductTag)) return false;
      }

      if (selectedCountry !== "ALL") {
        if (
          (b.country || "").trim().toLowerCase() !==
          selectedCountry.toLowerCase()
        ) {
          return false;
        }
      }

      if (selectedStatus !== "ALL") {
        if (b.pipeline_status !== selectedStatus) return false;
      }

      if (selectedFitLevel !== "ALL") {
        const fit = getBuyerFitLevel(b);
        if (selectedFitLevel === "UNRATED") {
          if (fit !== null) return false;
        } else if (fit !== selectedFitLevel) {
          return false;
        }
      }

      if (selectedSendWindow !== "ALL") {
        const timing = getBuyerOutreachTiming(b.country, b.city, nowDate);
        if (!timing) return false;
        if (selectedSendWindow === "ACTIVE" && timing.status !== "ACTIVE") {
          return false;
        }
        if (selectedSendWindow === "UPCOMING" && timing.status !== "UPCOMING") {
          return false;
        }
        if (
          selectedSendWindow === "ACTIVE_OR_UPCOMING" &&
          timing.status !== "ACTIVE" &&
          timing.status !== "UPCOMING"
        ) {
          return false;
        }
      }

      if (q) {
        const haystack = [
          b.company_name,
          b.normalized_name,
          b.company_domain || "",
          b.country,
          b.city,
          b.pic_name,
          b.email,
          b.whatsapp || "",
          b.website,
          ...(b.sectors || []),
          ...(b.product_tags || []),
          b.notes,
        ]
          .join(" ")
          .toLowerCase();

        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    // Urutkan hasil sesuai pilihan pengguna
    return [...results].sort((a, b) => {
      if (sortBy === "NAME_ASC") {
        return (a.company_name || "").localeCompare(b.company_name || "");
      }
      if (sortBy === "COUNTRY_ASC") {
        const ca = (a.country || "zzz").trim();
        const cb = (b.country || "zzz").trim();
        const cmp = ca.localeCompare(cb);
        return cmp !== 0
          ? cmp
          : (a.company_name || "").localeCompare(b.company_name || "");
      }
      if (sortBy === "NEWEST") {
        const ta = new Date(a.created_at || 0).getTime();
        const tb = new Date(b.created_at || 0).getTime();
        return tb - ta;
      }
      if (sortBy === "LAST_EMAIL") {
        const ta = a.last_email_at ? new Date(a.last_email_at).getTime() : 0;
        const tb = b.last_email_at ? new Date(b.last_email_at).getTime() : 0;
        return tb - ta;
      }

      // Default ("TARGET"): Prioritaskan seluruh data Target Mingguan (#1 s/d #25) di paling atas
      const rankA = targetQueueMap.get(a.id);
      const rankB = targetQueueMap.get(b.id);
      if (rankA && rankB) return rankA - rankB;
      if (rankA && !rankB) return -1;
      if (!rankA && rankB) return 1;
      return 0;
    });
  }, [
    buyers,
    currentWeekBuyers,
    previousWeekBuyers,
    activeTab,
    selectedTimeRange,
    searchQuery,
    selectedSector,
    selectedProductTag,
    selectedCountry,
    selectedStatus,
    selectedFitLevel,
    selectedSendWindow,
    nowDate,
    sortBy,
    showTargetQueueOnly,
    targetQueue,
    targetQueueMap,
  ]);

  // Reset ke halaman 1 setiap kali filter/tab/pencarian/sort berubah
  useEffect(() => {
    setCurrentPage(1);
  }, [
    activeTab,
    searchQuery,
    selectedSector,
    selectedProductTag,
    selectedCountry,
    selectedStatus,
    selectedFitLevel,
    selectedSendWindow,
    selectedTimeRange,
    sortBy,
    showTargetQueueOnly,
    pageSize,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredBuyers.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedBuyers = useMemo(() => {
    const startIdx = (safeCurrentPage - 1) * pageSize;
    return filteredBuyers.slice(startIdx, startIdx + pageSize);
  }, [filteredBuyers, safeCurrentPage, pageSize]);

  const pageNumbers = useMemo(
    () => getPaginationNumbers(safeCurrentPage, totalPages),
    [safeCurrentPage, totalPages]
  );

  const detailBuyerIndex = useMemo(() => {
    if (!detailBuyerId) return -1;
    return filteredBuyers.findIndex((b) => b.id === detailBuyerId);
  }, [filteredBuyers, detailBuyerId]);

  const detailBuyer = useMemo(() => {
    if (!detailBuyerId) return null;
    if (detailBuyerIndex >= 0) return filteredBuyers[detailBuyerIndex];
    return buyers.find((b) => b.id === detailBuyerId) || null;
  }, [detailBuyerId, detailBuyerIndex, filteredBuyers, buyers]);

  const handleNavigateDrawer = (direction: "prev" | "next") => {
    if (detailBuyerIndex < 0) return;
    const nextIdx =
      direction === "prev" ? detailBuyerIndex - 1 : detailBuyerIndex + 1;
    if (nextIdx < 0 || nextIdx >= filteredBuyers.length) return;
    const nextBuyer = filteredBuyers[nextIdx];
    setDetailBuyerId(nextBuyer.id);
    // Sinkronkan halaman tabel bila navigasi melewati batas halaman
    const targetPage = Math.floor(nextIdx / pageSize) + 1;
    if (targetPage !== safeCurrentPage) {
      setCurrentPage(targetPage);
    }
  };

  const hasActiveFilters =
    activeTab !== "ALL" ||
    Boolean(searchQuery.trim()) ||
    selectedSector !== "ALL" ||
    selectedProductTag !== "ALL" ||
    selectedCountry !== "ALL" ||
    selectedStatus !== "ALL" ||
    selectedFitLevel !== "ALL" ||
    selectedSendWindow !== "ALL" ||
    selectedTimeRange !== "ALL" ||
    showTargetQueueOnly;

  const resetAllFilters = () => {
    setActiveTab("ALL");
    setSearchQuery("");
    setSelectedSector("ALL");
    setSelectedProductTag("ALL");
    setSelectedCountry("ALL");
    setSelectedStatus("ALL");
    setSelectedFitLevel("ALL");
    setSelectedSendWindow("ALL");
    setSelectedTimeRange("ALL");
    setSortBy("TARGET");
    setShowTargetQueueOnly(false);
    setCurrentPage(1);
  };

  const handleOpenOutreachEmail = (buyer: BuyerRecord) => {
    if (!buyer.email) return;
    // Tab Gmail dibuka langsung secara native oleh <a href="..." target="_blank"> agar tidak diblokir popup blocker browser.
    // Jika buyer masih berstatus "New Lead", tampilkan prompt cepat untuk auto-update ke "Cold Outreach Sent".
    if (buyer.pipeline_status === "New Lead") {
      setOutreachConfirmBuyer(buyer);
    }
  };

  const handleExportWeeklyMonday = () => {
    // Jika user sedang memilih filter "PREVIOUS_MONDAY", export minggu lalu (Senin-Minggu);
    // defaultnya export data baru sejak hari Senin minggu ini.
    const mode =
      selectedTimeRange === "PREVIOUS_MONDAY"
        ? "previous_week"
        : "current_week";
    const rangeInfo = getMondayWeekRange(mode);
    const weeklyData = filterBuyersByMondayRange(buyers, mode, "created_at");

    if (weeklyData.length === 0) {
      showToast(
        `Tidak ada data buyer baru pada periode ${rangeInfo.label}.`
      );
      return;
    }

    exportBuyersToExcel(
      weeklyData,
      `Buyers_Weekly_${rangeInfo.fileTag}`,
      `Weekly (${rangeInfo.fileTag})`
    );
    showToast(
      `Berhasil mengunduh ${weeklyData.length} data buyer baru (${rangeInfo.label}).`
    );
  };

  const handleOpenAddBuyer = () => {
    setEditingBuyer(null);
    setIsBuyerModalOpen(true);
  };

  const handleOpenEditBuyer = (buyer: BuyerRecord) => {
    setEditingBuyer(buyer);
    setIsBuyerModalOpen(true);
  };

  const handleBuyerSaved = (
    saved: BuyerRecord,
    action: "created" | "updated"
  ) => {
    setBuyers((prev) => {
      if (action === "created") {
        return [saved, ...prev];
      }
      return prev.map((b) => (b.id === saved.id ? saved : b));
    });
    showToast(
      action === "created"
        ? `Buyer "${saved.company_name}" ditambahkan.`
        : `Data "${saved.company_name}" diperbarui.`
    );
  };

  const handleQuickStatusChange = async (
    buyer: BuyerRecord,
    newStatus: PipelineStatus
  ) => {
    try {
      const isOutreachStatus = [
        "Cold Outreach Sent",
        "Email 2",
        "Email 3",
        "Email 4",
      ].includes(newStatus);

      const updates: {
        pipeline_status: PipelineStatus;
        last_email_at?: string;
      } = {
        pipeline_status: newStatus,
      };

      if (isOutreachStatus) {
        updates.last_email_at = new Date().toISOString();
      }

      const updated = await updateBuyerStatusOrNotes(buyer.id, updates);
      setBuyers((prev) =>
        prev.map((b) => (b.id === buyer.id ? updated : b))
      );
      showToast(`Status "${buyer.company_name}" diubah ke ${newStatus}.`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Gagal memperbarui status."
      );
    }
  };

  const handleSingleAiCheck = async (buyer: BuyerRecord) => {
    if (aiCheckingBuyerId) return;
    setAiCheckingBuyerId(buyer.id);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        const token = data?.session?.access_token;
        if (token) headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch("/api/ai-analyze-buyers", {
        method: "POST",
        headers,
        body: JSON.stringify({
          buyers: [
            {
              id: buyer.id,
              company_name: buyer.company_name,
              country: buyer.country,
              city: buyer.city,
              website: buyer.website,
              email: buyer.email,
              whatsapp: buyer.whatsapp || "",
              company_domain: buyer.company_domain,
            },
          ],
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data?.code === "AI_NOT_CONFIGURED") {
          setIsAiModalOpen(true);
        }
        throw new Error(data?.error || "Gagal menganalisis buyer dengan AI.");
      }

      const item: AiAnalysisOutputItem | undefined = data?.results?.[0];
      if (!item) {
        throw new Error("Respons AI kosong.");
      }

      const { record } = await applyAiBuyerAnalysis(buyer, {
        verdict: item.verdict,
        confidence: item.confidence,
        sectors: item.sectors,
        product_tags: item.product_tags,
        summary: item.summary,
        reason: item.reason,
        suggested_country: item.suggested_country,
        suggested_email: item.suggested_email,
        suggested_whatsapp: item.suggested_whatsapp,
        provider: item.provider,
      });

      setBuyers((prev) => prev.map((b) => (b.id === record.id ? record : b)));
      showToast(
        `"${buyer.company_name}" → ${item.verdict}${
          item.product_tags.length > 0
            ? ` (${item.product_tags.slice(0, 2).join(", ")})`
            : ""
        }`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Gagal menjalankan pengecekan otomatis."
      );
    } finally {
      setAiCheckingBuyerId(null);
    }
  };

  const handleDeleteBuyer = async (buyer: BuyerRecord) => {
    const confirmed = window.confirm(
      `Hapus perusahaan "${buyer.company_name}" dari database?`
    );
    if (!confirmed) return;

    try {
      await deleteBuyerRecord(buyer.id);
      setBuyers((prev) => prev.filter((b) => b.id !== buyer.id));
      showToast(`"${buyer.company_name}" dihapus.`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Gagal menghapus data buyer."
      );
    }
  };

  const handleDeleteAllBuyers = async () => {
    if (buyers.length === 0) return;
    const confirmed = window.confirm(
      `Yakin ingin menghapus SELURUH (${buyers.length}) data buyer dari database secara permanen?`
    );
    if (!confirmed) return;

    try {
      await deleteAllBuyers();
      setBuyers([]);
      showToast("Seluruh data buyer berhasil dihapus dari database.");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Gagal menghapus seluruh data."
      );
    }
  };

  return (
    <div className="lustro-bg min-h-screen flex flex-col">
      {/* Minimal Lustro Top Chrome */}
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#0a0e1a]/80 backdrop-blur-xl">
        <div className="max-w-[1380px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 shrink-0">
            <div className="lustro-logo" />
            <div className="flex items-center gap-2.5 whitespace-nowrap">
              <span className="font-display font-semibold text-base tracking-tight text-white">
                Export CRM
              </span>
              <span className="text-indigo-300 font-light hidden md:inline">
                /
              </span>
              <span className="text-xs text-white/55 hidden md:inline">
                Bumi Sari Lokal &amp; Karaya Living
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="btn-lustro-secondary"
            >
              <Upload className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
              <span className="hidden md:inline">Import .xlsx</span>
            </button>

            {/* Tombol Export Mingguan (Per Hari Senin) */}
            <button
              type="button"
              onClick={handleExportWeeklyMonday}
              title={`Export data buyer baru (${
                selectedTimeRange === "PREVIOUS_MONDAY"
                  ? previousMondayInfo.label
                  : currentMondayInfo.label
              })`}
              className="btn-lustro-secondary"
            >
              <Calendar className="w-3.5 h-3.5 text-pink-300 shrink-0" />
              <span className="hidden sm:inline">
                Export Mingguan ({
                  selectedTimeRange === "PREVIOUS_MONDAY"
                    ? previousWeekBuyers.length
                    : currentWeekBuyers.length
                })
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportBuyersToExcel(
                  filteredBuyers,
                  hasActiveFilters ? "Buyers_Filtered" : "Buyers_All"
                )
              }
              title="Export seluruh data yang tampil di tabel saat ini"
              className="btn-lustro-secondary"
            >
              <Download className="w-3.5 h-3.5 text-white/70 shrink-0" />
              <span className="hidden lg:inline">
                Export ({filteredBuyers.length})
              </span>
            </button>

            <button
              type="button"
              onClick={handleOpenAddBuyer}
              className="btn-lustro-primary"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>New Buyer</span>
            </button>

            <div className="h-5 w-[1px] bg-white/10 mx-1 hidden sm:block shrink-0" />

            {user.role === "admin" && buyers.length > 0 && (
              <button
                type="button"
                onClick={handleDeleteAllBuyers}
                title="Hapus seluruh data buyer dari database"
                className="w-9 h-9 rounded-full bg-white/6 hover:bg-rose-500/20 border border-white/12 hover:border-rose-400/35 flex items-center justify-center text-rose-300/80 hover:text-rose-200 transition cursor-pointer shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsTeamModalOpen(true)}
              title="Kelola Akses Tim & Persetujuan (ACC) Akun"
              className="w-9 h-9 rounded-full bg-white/6 hover:bg-white/14 border border-white/12 flex items-center justify-center text-amber-300 hover:text-amber-200 transition cursor-pointer relative shrink-0"
            >
              <Users className="w-4 h-4" />
              {pendingTeamCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-[#0a0e1a] font-mono font-bold text-[10px] flex items-center justify-center">
                  {pendingTeamCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsSetupModalOpen(true)}
              title="Database Settings"
              className="w-9 h-9 rounded-full bg-white/6 hover:bg-white/14 border border-white/12 flex items-center justify-center text-white/70 hover:text-white transition cursor-pointer shrink-0"
            >
              <Settings2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onSignOut}
              title={`Sign out (${user.email})`}
              className="w-9 h-9 rounded-full bg-white/6 hover:bg-white/14 border border-white/12 flex items-center justify-center text-white/70 hover:text-white transition cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-5 sm:px-8 py-8 space-y-6">
        {/* Floating Toast (selalu terlihat walau sedang scroll ke bawah tabel) */}
        {toastMsg && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-20 right-5 z-50 max-w-md glass-card px-4 py-3 bg-[#10172b]/95 backdrop-blur-xl border border-indigo-400/40 shadow-2xl flex items-center justify-between gap-4 text-xs text-white/95"
          >
            <span>{toastMsg}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              aria-label="Tutup notifikasi"
              className="text-white/50 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Minimal 4-Card Analytics Strip */}
        <AnalyticsCards
          buyers={buyers}
          selectedSector={selectedSector}
          onSelectSector={setSelectedSector}
          selectedCountry={selectedCountry}
          onSelectCountry={setSelectedCountry}
          selectedStatus={selectedStatus}
          onSelectStatus={setSelectedStatus}
        />

        {/* Weekly Outreach Campaign & Target 25 Bar (Per Hari Senin) */}
        <section
          aria-label="Target Outreach Mingguan (Per Hari Senin)"
          className="glass-card p-4 border border-amber-400/20 bg-gradient-to-r from-amber-500/[0.05] via-transparent to-indigo-500/[0.04]"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex h-2 w-2 relative">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-400" />
                </span>
                <span className="font-mono-label text-amber-300 text-xs">
                  TARGET OUTREACH MINGGUAN (PER SENIN)
                </span>
                <span className="text-white/30 text-xs">•</span>
                <span className="text-xs text-white/70">
                  Target: <strong>25 Kontak</strong> / Minggu
                </span>
                <span className="text-white/30 text-xs">•</span>
                <span className="text-xs text-white/50">
                  {currentMondayInfo.label}
                </span>
                {selectedCountry !== "ALL" && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-200 border border-amber-400/30">
                    Fokus Pasar: <strong>{selectedCountry}</strong>
                  </span>
                )}
                {selectedSector !== "ALL" && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-500/15 text-indigo-200 border border-indigo-400/30">
                    Sektor: {selectedSector}
                  </span>
                )}
              </div>

              {/* Progress & Stat */}
              <div className="flex items-center gap-3">
                <div className="flex items-baseline gap-1.5 shrink-0">
                  <span className="font-display text-2xl font-semibold text-white">
                    {weeklySentCount}
                  </span>
                  <span className="text-sm text-white/45 font-mono">/ 25</span>
                  <span className="text-xs text-emerald-400 font-medium ml-1">
                    ({Math.min(100, Math.round((weeklySentCount / 25) * 100))}%)
                  </span>
                </div>

                <div className="flex-1 max-w-sm h-2.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-500"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((weeklySentCount / 25) * 100)
                      )}%`,
                    }}
                  />
                </div>

                <span className="text-xs text-white/50 hidden sm:inline">
                  {Math.max(0, 25 - weeklySentCount)} data lagi menuju target
                </span>
              </div>

              <div className="text-[11px] text-white/40">
                Hanya memasukkan data yang sudah memiliki email &amp; sektor/produk terverifikasi (mengabaikan &quot;Sheet1&quot; / data belum dicek).
              </div>
            </div>

            {/* Quick Actions & Queue Toggle */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsAiModalOpen(true)}
                title="Cek kecocokan website & produk buyer secara otomatis"
                className="py-2 px-3.5 rounded-xl text-xs font-medium transition cursor-pointer flex items-center gap-2 border bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 border-indigo-400/35"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                <span>
                  Cek Otomatis
                  {uncheckedAiCount > 0 ? ` (${uncheckedAiCount} Belum Dicek)` : ""}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowTargetQueueOnly((prev) => !prev)}
                className={`py-2 px-3.5 rounded-xl text-xs font-medium transition cursor-pointer flex items-center gap-2 border ${
                  showTargetQueueOnly
                    ? "bg-amber-400 text-black border-amber-300 font-semibold shadow-lg shadow-amber-500/20"
                    : "bg-white/5 hover:bg-white/10 text-white/80 border-white/12"
                }`}
              >
                <Target className="w-3.5 h-3.5" />
                <span>
                  {showTargetQueueOnly
                    ? "Tampilkan Semua Buyer"
                    : `Tampilkan 25 Antrean Target (${targetQueue.length})`}
                </span>
                {showTargetQueueOnly && (
                  <span className="w-1.5 h-1.5 rounded-full bg-black ml-0.5" />
                )}
              </button>
            </div>
          </div>
        </section>

        {/* Workflow Tabs (Pemisahan Alur Kerja untuk Ribuan Data) */}
        <section
          aria-label="Tab Alur Kerja Buyer"
          className="flex flex-wrap items-center gap-2"
        >
          {(
            [
              { id: "ALL", label: "Semua", count: tabCounts.ALL },
              {
                id: "READY",
                label: "Siap Di-email",
                count: tabCounts.READY,
                accent: "text-emerald-300",
              },
              {
                id: "UNCHECKED",
                label: "Belum Dicek",
                count: tabCounts.UNCHECKED,
                accent: "text-amber-300",
              },
              {
                id: "FOLLOWUP",
                label: "Follow-up",
                count: tabCounts.FOLLOWUP,
                accent: "text-cyan-300",
              },
              {
                id: "DEAL",
                label: "Deal / Aktif",
                count: tabCounts.DEAL,
                accent: "text-indigo-300",
              },
              {
                id: "ARCHIVE",
                label: "Arsip / Tidak Cocok",
                count: tabCounts.ARCHIVE,
                accent: "text-white/50",
              },
            ] as {
              id: WorkflowTab;
              label: string;
              count: number;
              accent?: string;
            }[]
          ).map((tab) => {
            const isActive = !showTargetQueueOnly && activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setShowTargetQueueOnly(false);
                  setActiveTab(tab.id);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-medium transition cursor-pointer inline-flex items-center gap-2 border ${
                  isActive
                    ? "bg-white text-[#0a0e1a] border-white font-semibold shadow-sm"
                    : "bg-white/[0.03] hover:bg-white/[0.08] text-white/75 border-white/10"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                    isActive
                      ? "bg-[#0a0e1a]/12 text-[#0a0e1a]"
                      : `bg-white/6 ${tab.accent || "text-white/55"}`
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </section>

        {/* Sleek Filter & Sort Bar (Glassmorphic Custom Select + Searchable Countries/Products) */}
        <section
          aria-label="Pencarian dan Filter Buyer"
          className="glass-card p-3.5 relative z-20"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 items-center">
            <div className="relative sm:col-span-2 lg:col-span-1 xl:col-span-2">
              <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Cari perusahaan, domain, PIC, negara, atau produk"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari perusahaan, domain, notes..."
                className="input-lustro w-full pl-10 pr-8 py-2.5 text-[13px]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Bersihkan pencarian"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/40 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter Periode Mingguan (Per Hari Senin) */}
            <LustroSelect
              ariaLabel="Filter berdasarkan Periode Mingguan"
              value={selectedTimeRange}
              onChange={(val) =>
                setSelectedTimeRange(
                  val as "ALL" | "CURRENT_MONDAY" | "PREVIOUS_MONDAY"
                )
              }
              icon={<Calendar className="w-3.5 h-3.5" />}
              options={[
                { value: "ALL", label: "Semua Waktu", count: buyers.length },
                {
                  value: "CURRENT_MONDAY",
                  label: `Baru Minggu Ini (${currentMondayInfo.label})`,
                  count: currentWeekBuyers.length,
                },
                {
                  value: "PREVIOUS_MONDAY",
                  label: `1 Minggu Lalu (${previousMondayInfo.label})`,
                  count: previousWeekBuyers.length,
                },
              ]}
            />

            {/* Filter Sektor */}
            <LustroSelect
              ariaLabel="Filter berdasarkan Sektor"
              value={selectedSector}
              onChange={setSelectedSector}
              icon={<Layers className="w-3.5 h-3.5" />}
              options={[
                { value: "ALL", label: "Semua Sektor" },
                {
                  value: "Bumi Sari Lokal",
                  label: "Bumi Sari Lokal",
                  dotClass: "bg-indigo-400",
                },
                {
                  value: "Karaya Living",
                  label: "Karaya Living",
                  dotClass: "bg-pink-400",
                },
                {
                  value: "CROSS_SECTOR",
                  label: "Keduanya (Cross-Sector)",
                  dotClass: "bg-cyan-400",
                },
              ]}
            />

            {/* Filter Produk (Searchable & Grouped) */}
            <LustroSelect
              ariaLabel="Filter berdasarkan Produk"
              value={selectedProductTag}
              onChange={setSelectedProductTag}
              icon={<Package className="w-3.5 h-3.5" />}
              searchable
              searchPlaceholder="Cari produk..."
              options={[
                { value: "ALL", label: "Semua Produk" },
                ...BUMI_SARI_PRODUCTS.map<LustroSelectOption>((p) => ({
                  value: p,
                  label: p,
                  group: "Bumi Sari Lokal",
                })),
                ...KARAYA_LIVING_PRODUCTS.map<LustroSelectOption>((p) => ({
                  value: p,
                  label: p,
                  group: "Karaya Living",
                })),
              ]}
            />

            {/* Filter Negara (Searchable + Deduplicated + Counts) */}
            <LustroSelect
              ariaLabel="Filter berdasarkan Negara"
              value={selectedCountry}
              onChange={setSelectedCountry}
              icon={<Globe className="w-3.5 h-3.5" />}
              searchable
              searchPlaceholder="Ketik nama negara..."
              options={[
                {
                  value: "ALL",
                  label: "Semua Negara",
                  count: uniqueCountries.length,
                },
                ...uniqueCountries.map<LustroSelectOption>((c) => ({
                  value: c.label,
                  label: c.label,
                  count: c.count,
                })),
              ]}
            />

            {/* Filter Pipeline Status */}
            <LustroSelect
              ariaLabel="Filter berdasarkan Status Pipeline"
              value={selectedStatus}
              onChange={setSelectedStatus}
              icon={<Tag className="w-3.5 h-3.5" />}
              options={[
                { value: "ALL", label: "Semua Status" },
                ...PIPELINE_STATUSES.map<LustroSelectOption>((st) => ({
                  value: st.value,
                  label: st.label,
                  dotClass: st.dotColor,
                })),
              ]}
            />

            {/* Filter Tingkat Kecocokan */}
            <LustroSelect
              ariaLabel="Filter berdasarkan Tingkat Kecocokan"
              value={selectedFitLevel}
              onChange={setSelectedFitLevel}
              icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
              options={[
                { value: "ALL", label: "Semua Kecocokan" },
                {
                  value: "Sangat Cocok",
                  label: "Sangat Cocok",
                  dotClass: "bg-emerald-400",
                },
                {
                  value: "Cocok",
                  label: "Cocok",
                  dotClass: "bg-cyan-400",
                },
                {
                  value: "Tidak Cocok",
                  label: "Tidak Cocok",
                  dotClass: "bg-rose-400",
                },
                {
                  value: "UNRATED",
                  label: "Belum Dinilai",
                  dotClass: "bg-white/35",
                },
              ]}
            />

            {/* Filter Waktu Kirim Email (Berdasarkan Jam Kerja Lokal) */}
            <LustroSelect
              ariaLabel="Filter berdasarkan Waktu Kirim Email"
              value={selectedSendWindow}
              onChange={setSelectedSendWindow}
              icon={<Clock className="w-3.5 h-3.5" />}
              options={[
                { value: "ALL", label: "Semua Waktu Kirim" },
                {
                  value: "ACTIVE",
                  label: "Jam Kerja Aktif",
                  dotClass: "bg-emerald-400",
                },
                {
                  value: "UPCOMING",
                  label: "Menjelang Jam Kerja",
                  dotClass: "bg-amber-400",
                },
                {
                  value: "ACTIVE_OR_UPCOMING",
                  label: "Aktif & Menjelang Jam Kerja",
                  dotClass: "bg-cyan-400",
                },
              ]}
            />

            {/* Urutkan (Sort) */}
            <LustroSelect
              ariaLabel="Urutkan daftar perusahaan"
              value={sortBy}
              defaultValue="TARGET"
              onChange={(val) => setSortBy(val as SortOption)}
              icon={<ArrowUpDown className="w-3.5 h-3.5" />}
              options={[
                { value: "TARGET", label: "Urutkan: Prioritas Target" },
                { value: "NEWEST", label: "Urutkan: Terbaru Diinput" },
                { value: "NAME_ASC", label: "Urutkan: Nama (A–Z)" },
                { value: "COUNTRY_ASC", label: "Urutkan: Negara (A–Z)" },
                { value: "LAST_EMAIL", label: "Urutkan: Terakhir Di-email" },
              ]}
            />
          </div>

          {hasActiveFilters && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 mt-3 border-t border-white/6 px-1 text-xs text-white/50">
              <span>
                Menampilkan{" "}
                <strong className="text-white">{filteredBuyers.length}</strong>{" "}
                dari {buyers.length} perusahaan
                {showTargetQueueOnly && ` • Mode: 25 Antrean Target`}
                {selectedCountry !== "ALL" && ` • Negara: ${selectedCountry}`}
                {selectedStatus !== "ALL" && ` • Status: ${selectedStatus}`}
                {selectedFitLevel !== "ALL" &&
                  ` • Kecocokan: ${
                    selectedFitLevel === "UNRATED"
                      ? "Belum Dinilai"
                      : selectedFitLevel
                  }`}
                {selectedSendWindow !== "ALL" &&
                  ` • Waktu Kirim: ${
                    selectedSendWindow === "ACTIVE"
                      ? "Jam Kerja Aktif"
                      : selectedSendWindow === "UPCOMING"
                      ? "Menjelang Jam Kerja"
                      : "Aktif & Menjelang Jam Kerja"
                  }`}
                {selectedTimeRange === "CURRENT_MONDAY" &&
                  ` • Periode: ${currentMondayInfo.label}`}
                {selectedTimeRange === "PREVIOUS_MONDAY" &&
                  ` • Periode: ${previousMondayInfo.label}`}
              </span>
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-indigo-300 hover:text-white transition cursor-pointer"
              >
                Reset semua filter
              </button>
            </div>
          )}
        </section>

        {/* Lustro Comparison-Style Data Table (Paginated for 1000+ rows) */}
        <section className="glass-card overflow-hidden">
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="buyers-table-caption"
            className="table-wrapper overflow-x-auto max-w-full"
          >
            <table className="w-full text-left border-separate border-spacing-0 text-sm">
              <caption id="buyers-table-caption" className="sr-only">
                Daftar Buyer Ekspor B2B Bumi Sari Lokal dan Karaya Living
              </caption>
              <thead className="sticky top-0 z-20 bg-[#0d1220]/95 backdrop-blur-xl">
                <tr>
                  <th
                    scope="col"
                    className="py-4 px-5 font-mono-label text-white/45 border-b border-white/10 sticky left-0 z-20 bg-[#0d1220] min-w-[230px]"
                  >
                    Company
                  </th>
                  <th
                    scope="col"
                    className="py-4 px-4 font-display font-medium text-white/70 border-b border-white/10 min-w-[190px]"
                  >
                    Location &amp; Hours
                  </th>
                  <th
                    scope="col"
                    className="py-4 px-4 font-display font-medium text-white/70 border-b border-white/10 min-w-[300px]"
                  >
                    Sectors &amp; Products
                  </th>
                  <th
                    scope="col"
                    className="py-4 px-4 font-display font-medium text-white/70 border-b border-white/10 min-w-[180px]"
                  >
                    Contact / PIC
                  </th>
                  <th
                    scope="col"
                    className="py-4 px-4 font-display font-medium text-white/70 border-b border-white/10 min-w-[240px]"
                  >
                    Status &amp; Notes
                  </th>
                  <th
                    scope="col"
                    className="py-4 px-5 font-display font-medium text-white/70 border-b border-white/10 text-right min-w-[140px]"
                  >
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-white/6">
                {filteredBuyers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-16 px-6 text-center text-white/45"
                    >
                      <div className="font-display text-base text-white/75">
                        No matching companies found
                      </div>
                      <p className="text-xs mt-1">
                        Try adjusting your search or filter criteria.
                      </p>
                    </td>
                  </tr>
                ) : (
                  paginatedBuyers.map((buyer) => {
                    const statusMeta =
                      PIPELINE_STATUSES.find(
                        (s) => s.value === buyer.pipeline_status
                      ) || {
                        value: buyer.pipeline_status,
                        label: buyer.pipeline_status,
                        colorClass:
                          "bg-amber-500/12 text-amber-200 border-amber-400/25",
                        dotColor: "bg-amber-400",
                      };

                    const queueRank = targetQueueMap.get(buyer.id);
                    const isTarget = Boolean(queueRank);
                    const isNewLead = buyer.pipeline_status === "New Lead";
                    const isVerified = isBuyerSectorsAndProductsVerified(buyer);

                    return (
                      <tr
                        key={buyer.id}
                        className={`group transition align-top ${
                          isTarget
                            ? "bg-amber-500/[0.04] hover:bg-amber-500/[0.08]"
                            : "hover:bg-white/[0.03]"
                        }`}
                      >
                        {/* Company & Domain */}
                        <th
                          scope="row"
                          className={`py-4 px-5 font-normal text-left sticky left-0 z-10 transition border-r border-white/5 ${
                            isTarget
                              ? "bg-[#101625] group-hover:bg-[#151c2e] border-l-4 border-l-amber-400"
                              : "bg-[#0b101d] group-hover:bg-[#111729]"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setDetailBuyerId(buyer.id)}
                              title="Klik untuk membuka detail & catatan lengkap"
                              className="font-display font-medium text-white hover:text-indigo-300 text-[15px] leading-snug text-left transition cursor-pointer"
                            >
                              {buyer.company_name}
                            </button>
                            {queueRank && (
                              <span
                                title={`Target Outreach #${queueRank} Minggu Ini`}
                                className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-400 text-black shrink-0 tracking-wider"
                              >
                                #{queueRank} TARGET
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center gap-2 font-mono text-xs text-white/40">
                            {buyer.company_domain && (
                              <span>{buyer.company_domain}</span>
                            )}
                            {isNewLead && !buyer.email && (
                              <span className="text-amber-400/80 font-sans text-[11px]">
                                ⚠️ Email belum ada
                              </span>
                            )}
                            {isNewLead && buyer.email && !isVerified && (
                              <span className="text-amber-400/80 font-sans text-[11px]">
                                ⚠️ Belum dicek (Sektor/Produk)
                              </span>
                            )}
                            {buyer.created_at && (
                              <span className="text-[10px] text-white/30">
                                •{" "}
                                {new Date(buyer.created_at).toLocaleDateString(
                                  "id-ID",
                                  { day: "2-digit", month: "short" }
                                )}
                              </span>
                            )}
                          </div>
                        </th>

                        {/* Location & Corporate Email Timing */}
                        <td className="py-4 px-4">
                          <div className="text-white/85 font-medium text-xs">
                            {buyer.country || "—"}
                          </div>
                          {buyer.city && (
                            <div className="text-xs text-white/45 mt-0.5">
                              {buyer.city}
                            </div>
                          )}
                          {(() => {
                            const timing = getBuyerOutreachTiming(
                              buyer.country,
                              buyer.city,
                              nowDate
                            );
                            if (!timing) return null;
                            return (
                              <div
                                title={`Waktu lokal: ${timing.localDayName}, ${timing.localTimeStr} (${timing.timeZone}) • Hari kerja: ${timing.workdaysLabel} • Jam kerja lokal 09:00–17:00 = ${timing.wibWorkWindow}`}
                                className="mt-2 pt-1.5 border-t border-white/6 space-y-0.5"
                              >
                                <div className="flex items-center gap-1.5 text-[11px]">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${timing.dotClass}`}
                                  />
                                  <span className={`font-medium ${timing.textClass}`}>
                                    {timing.statusLabel}
                                  </span>
                                </div>
                                <div className="text-[10px] font-mono text-white/45">
                                  {timing.localTimeStr} lokal
                                </div>
                                <div className="text-[10px] text-white/55">
                                  Ideal: {timing.wibWorkWindow}
                                </div>
                              </div>
                            );
                          })()}
                        </td>

                        {/* Sectors & Products */}
                        <td className="py-4 px-4">
                          {(() => {
                            const officialTags = (buyer.product_tags || []).filter(
                              (tag) => ALL_PRODUCTS.includes(tag)
                            );
                            const activeSectors = inferSectorsFromProductTags(
                              officialTags,
                              []
                            );
                            return (
                              <>
                                {activeSectors.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 mb-2">
                                    {activeSectors.map((sec) => {
                                      const isBumi = sec === "Bumi Sari Lokal";
                                      return (
                                        <span
                                          key={sec}
                                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                                            isBumi
                                              ? SECTORS[0].badgeClass
                                              : SECTORS[1].badgeClass
                                          }`}
                                        >
                                          {sec}
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}

                                {officialTags.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {officialTags.map((tag) => (
                                      <button
                                        key={tag}
                                        type="button"
                                        onClick={() =>
                                          setSelectedProductTag(
                                            selectedProductTag === tag
                                              ? "ALL"
                                              : tag
                                          )
                                        }
                                        className="px-2 py-0.5 rounded-md text-[11px] bg-white/5 hover:bg-white/12 text-white/70 border border-white/8 transition cursor-pointer"
                                      >
                                        {tag}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </>
                            );
                          })()}

                          {(() => {
                            const fitLevel = getBuyerFitLevel(buyer);
                            if (!fitLevel) return null;
                            const meta = FIT_LEVEL_META[fitLevel];
                            return (
                              <div className="mt-1.5">
                                <span
                                  title={
                                    buyer.ai_summary ||
                                    `Tingkat kecocokan: ${meta.label}`
                                  }
                                  className={`px-2 py-0.5 rounded-full text-[10px] inline-flex items-center border ${meta.badgeClass}`}
                                >
                                  <span>{meta.label}</span>
                                </span>
                              </div>
                            );
                          })()}

                          {!isVerified && buyer.pipeline_status !== "Tidak Cocok" && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <span
                                title="Sektor & Produk belum dicek (masih Sheet1 atau kosong)"
                                className="text-[10px] font-mono text-amber-300/80 bg-amber-500/10 border border-amber-400/20 px-1.5 py-0.5 rounded inline-block"
                              >
                                Perlu Cek Produk
                              </span>
                            </div>
                          )}
                        </td>

                        {/* Contact / PIC */}
                        <td className="py-4 px-4">
                          <div className="text-xs font-medium text-white/85">
                            {buyer.pic_name || (
                              <span className="text-white/30">—</span>
                            )}
                          </div>
                          {buyer.email && (
                            <div className="text-xs text-white/45 truncate max-w-[190px] mt-0.5">
                              {buyer.email}
                            </div>
                          )}
                          {buyer.whatsapp && (
                            <div className="text-[11px] text-emerald-400/80 truncate max-w-[190px] mt-0.5 font-mono">
                              WA: {buyer.whatsapp}
                            </div>
                          )}
                        </td>

                        {/* Pipeline Status */}
                        <td className="py-4 px-4">
                          <select
                            aria-label={`Ubah status pipeline untuk ${buyer.company_name}`}
                            value={buyer.pipeline_status}
                            onChange={(e) =>
                              handleQuickStatusChange(
                                buyer,
                                e.target.value as PipelineStatus
                              )
                            }
                            className={`lustro-native-select px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer focus:outline-none ${statusMeta.colorClass}`}
                          >
                            {!PIPELINE_STATUSES.some(
                              (s) => s.value === buyer.pipeline_status
                            ) && (
                              <option
                                value={buyer.pipeline_status}
                                className="bg-[#0d1220] text-white/60"
                              >
                                {buyer.pipeline_status} (Lama)
                              </option>
                            )}
                            {PIPELINE_STATUSES.map((st) => (
                              <option
                                key={st.value}
                                value={st.value}
                                className="bg-[#0d1220] text-white"
                              >
                                {st.label}
                              </option>
                            ))}
                          </select>

                          {buyer.notes ? (
                            <button
                              type="button"
                              onClick={() => setDetailBuyerId(buyer.id)}
                              title="Klik untuk membaca atau mengedit catatan lengkap"
                              className="mt-2 block text-left w-full max-w-[260px] group/note cursor-pointer rounded-lg p-1.5 -ml-1.5 hover:bg-white/[0.05] transition"
                            >
                              <p className="text-xs text-white/65 group-hover/note:text-white/90 line-clamp-2 leading-relaxed">
                                {buyer.notes}
                              </p>
                              <span className="inline-flex items-center gap-1 text-[10px] text-indigo-300/80 group-hover/note:text-indigo-200 mt-0.5">
                                <FileText className="w-2.5 h-2.5" />
                                <span>Baca selengkapnya</span>
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDetailBuyerId(buyer.id)}
                              className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-white/30 hover:text-indigo-300 transition cursor-pointer"
                            >
                              <FileText className="w-3 h-3" />
                              <span>Tambah catatan</span>
                            </button>
                          )}

                          {/* Waktu Terakhir Di-email */}
                          {buyer.last_email_at ? (
                            <div
                              title={`Waktu terakhir di-email: ${new Date(
                                buyer.last_email_at
                              ).toLocaleString("id-ID")}`}
                              className="flex items-center gap-1 text-[11px] text-cyan-300/85 mt-1.5 font-sans"
                            >
                              <Clock className="w-3 h-3 text-cyan-400 shrink-0" />
                              <span>
                                Di-email:{" "}
                                {formatLastEmailTime(buyer.last_email_at)}
                              </span>
                            </div>
                          ) : buyer.pipeline_status !== "New Lead" &&
                            buyer.pipeline_status !== "Tidak Cocok" &&
                            buyer.updated_at ? (
                            <div
                              title={`Waktu pembaruan: ${new Date(
                                buyer.updated_at
                              ).toLocaleString("id-ID")}`}
                              className="flex items-center gap-1 text-[11px] text-white/40 mt-1.5 font-sans"
                            >
                              <Clock className="w-3 h-3 text-white/30 shrink-0" />
                              <span>
                                Di-email:{" "}
                                {formatLastEmailTime(buyer.updated_at)}
                              </span>
                            </div>
                          ) : (
                            <div className="text-[11px] text-white/25 mt-1.5 font-sans">
                              Belum di-email
                            </div>
                          )}
                        </td>

                        {/* Quick Actions */}
                        <td className="py-4 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {buyer.website && (
                              <a
                                href={
                                  buyer.website.startsWith("http")
                                    ? buyer.website
                                    : `https://${buyer.website}`
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                title={buyer.website}
                                className="p-1.5 rounded-lg text-white/45 hover:text-white hover:bg-white/8 transition"
                              >
                                <ExternalLink className="w-4 h-4" />
                              </a>
                            )}

                            {buyer.email && (
                              <a
                                href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
                                  buyer.email.trim()
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => handleOpenOutreachEmail(buyer)}
                                title={`Kirim email ke ${buyer.email} (Gmail)`}
                                className={`inline-flex items-center gap-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                                  isTarget
                                    ? "bg-amber-400 text-black hover:bg-amber-300 font-semibold shadow-sm px-2.5 py-1"
                                    : "p-1.5 text-white/45 hover:text-indigo-300 hover:bg-white/8"
                                }`}
                              >
                                <Mail className="w-4 h-4" />
                                {isTarget && <span>Kirim Email</span>}
                              </a>
                            )}

                            {buyer.whatsapp && (() => {
                              const cleanDigits = buyer.whatsapp.replace(/\D/g, "");
                              const waNumber = cleanDigits.startsWith("0")
                                ? "62" + cleanDigits.slice(1)
                                : cleanDigits;
                              return (
                                <a
                                  href={`https://wa.me/${waNumber}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`WhatsApp: ${buyer.whatsapp}`}
                                  className="p-1.5 rounded-lg text-emerald-400/70 hover:text-emerald-300 hover:bg-emerald-500/10 transition"
                                >
                                  <MessageCircle className="w-4 h-4" />
                                </a>
                              );
                            })()}

                            {buyer.linkedin_url && (
                              <a
                                href={
                                  buyer.linkedin_url.startsWith("http")
                                    ? buyer.linkedin_url
                                    : `https://${buyer.linkedin_url}`
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                title="LinkedIn"
                                className="p-1.5 rounded-lg text-white/45 hover:text-white hover:bg-white/8 transition"
                              >
                                <Linkedin className="w-4 h-4" />
                              </a>
                            )}

                            <button
                              type="button"
                              onClick={() => handleSingleAiCheck(buyer)}
                              disabled={aiCheckingBuyerId !== null}
                              title="Cek website & kecocokan produk otomatis"
                              className="p-1.5 rounded-lg text-indigo-300/70 hover:text-indigo-200 hover:bg-indigo-500/15 transition cursor-pointer disabled:opacity-40"
                            >
                              {aiCheckingBuyerId === buyer.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Sparkles className="w-4 h-4" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenEditBuyer(buyer)}
                              title="Edit"
                              className="p-1.5 rounded-lg text-white/45 hover:text-indigo-300 hover:bg-white/8 transition cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>

                            {user.role === "admin" && (
                              <button
                                type="button"
                                onClick={() => handleDeleteBuyer(buyer)}
                                title="Delete"
                                className="p-1.5 rounded-lg text-white/35 hover:text-rose-400 hover:bg-white/8 transition cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer (Efektif untuk ribuan data) */}
          {filteredBuyers.length > 0 && (
            <div className="px-5 py-3.5 border-t border-white/8 bg-[#0d1220]/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-white/55">
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  Menampilkan{" "}
                  <strong className="text-white">
                    {(safeCurrentPage - 1) * pageSize + 1}–
                    {Math.min(safeCurrentPage * pageSize, filteredBuyers.length)}
                  </strong>{" "}
                  dari{" "}
                  <strong className="text-white">{filteredBuyers.length}</strong>{" "}
                  perusahaan
                </span>

                <label className="inline-flex items-center gap-1.5">
                  <span className="text-white/40">Per halaman:</span>
                  <select
                    aria-label="Jumlah baris per halaman"
                    value={pageSize}
                    onChange={(e) =>
                      setPageSize(Number(e.target.value) as 25 | 50 | 100)
                    }
                    className="bg-white/6 border border-white/12 rounded-lg px-2 py-1 text-xs text-white focus:outline-none cursor-pointer"
                  >
                    <option value={25} className="bg-[#0d1220]">
                      25
                    </option>
                    <option value={50} className="bg-[#0d1220]">
                      50
                    </option>
                    <option value={100} className="bg-[#0d1220]">
                      100
                    </option>
                  </select>
                </label>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safeCurrentPage <= 1}
                    onClick={() =>
                      setCurrentPage((p) => Math.max(1, p - 1))
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/12 text-white/80 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer inline-flex items-center gap-1"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Prev</span>
                  </button>

                  {pageNumbers.map((item, idx) =>
                    item === "..." ? (
                      <span
                        key={`ellipsis-${idx}`}
                        className="px-2 py-1 text-white/35 select-none"
                      >
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setCurrentPage(item)}
                        className={`min-w-[30px] px-2 py-1.5 rounded-lg text-xs font-mono transition cursor-pointer ${
                          item === safeCurrentPage
                            ? "bg-indigo-500 text-white font-semibold"
                            : "bg-white/4 hover:bg-white/10 text-white/70"
                        }`}
                      >
                        {item}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    disabled={safeCurrentPage >= totalPages}
                    onClick={() =>
                      setCurrentPage((p) => Math.min(totalPages, p + 1))
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/12 text-white/80 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer inline-flex items-center gap-1"
                  >
                    <span className="hidden sm:inline">Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      {/* Floating Prompt Konfirmasi Auto-Update Status Outreach */}
      {outreachConfirmBuyer && (
        <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-4 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="glass-card border border-amber-400/40 bg-[#0d1322]/95 backdrop-blur-xl p-4 rounded-2xl shadow-2xl flex items-center gap-4 max-w-lg w-full">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-mono text-amber-300 tracking-wider">
                OUTREACH DIBUKA DI GMAIL
              </div>
              <div className="text-sm font-medium text-white truncate">
                {outreachConfirmBuyer.company_name}
              </div>
              <div className="text-xs text-white/50 truncate">
                {outreachConfirmBuyer.email} • Ubah status ke Cold Outreach Sent?
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setOutreachConfirmBuyer(null)}
                className="btn-lustro-secondary text-xs py-1.5 px-3"
              >
                Nanti
              </button>
              <button
                type="button"
                onClick={() => {
                  handleQuickStatusChange(
                    outreachConfirmBuyer,
                    "Cold Outreach Sent"
                  );
                  setOutreachConfirmBuyer(null);
                }}
                className="py-1.5 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-semibold text-xs transition cursor-pointer flex items-center gap-1 shadow-sm"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Tandai Terkirim</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Detail Drawer (Notes Penuh + Navigasi Cepat) */}
      <BuyerDetailDrawer
        buyer={detailBuyer}
        currentIndex={detailBuyerIndex >= 0 ? detailBuyerIndex : 0}
        totalCount={filteredBuyers.length}
        isAiChecking={Boolean(
          detailBuyer && aiCheckingBuyerId === detailBuyer.id
        )}
        onClose={() => setDetailBuyerId(null)}
        onNavigate={handleNavigateDrawer}
        onQuickStatusChange={handleQuickStatusChange}
        onOpenOutreachEmail={handleOpenOutreachEmail}
        onSingleAiCheck={handleSingleAiCheck}
        onEditFull={(b) => {
          setDetailBuyerId(null);
          handleOpenEditBuyer(b);
        }}
        onBuyerUpdated={(updated) => {
          setBuyers((prev) =>
            prev.map((b) => (b.id === updated.id ? updated : b))
          );
        }}
      />

      {/* Modals */}
      <BuyerFormModal
        isOpen={isBuyerModalOpen}
        initialBuyer={editingBuyer}
        allBuyers={buyers}
        currentUserEmail={user.email}
        onClose={() => setIsBuyerModalOpen(false)}
        onSaved={handleBuyerSaved}
      />

      <ExcelImportModal
        isOpen={isImportModalOpen}
        currentUserEmail={user.email}
        onClose={() => setIsImportModalOpen(false)}
        onImportComplete={(allUpdatedBuyers, summaryText) => {
          setBuyers(allUpdatedBuyers);
          showToast(summaryText);
          // Jika ada data baru yang belum diverifikasi produknya, langsung tawarkan modal AI Screening
          const hasUnverified = allUpdatedBuyers.some(
            (b) =>
              b.pipeline_status === "New Lead" &&
              !isBuyerSectorsAndProductsVerified(b) &&
              !b.ai_checked_at
          );
          if (hasUnverified) {
            setIsAiModalOpen(true);
          }
        }}
      />

      <AiScreeningModal
        isOpen={isAiModalOpen}
        allBuyers={buyers}
        filteredBuyers={filteredBuyers}
        isBuyerVerifiedFn={isBuyerSectorsAndProductsVerified}
        onClose={() => setIsAiModalOpen(false)}
        onBuyerUpdated={(updated) => {
          setBuyers((prev) =>
            prev.map((b) => (b.id === updated.id ? updated : b))
          );
        }}
      />

      <SetupGuideModal
        isOpen={isSetupModalOpen}
        onClose={() => setIsSetupModalOpen(false)}
      />

      <TeamApprovalModal
        isOpen={isTeamModalOpen}
        currentUserEmail={user.email}
        currentUserRole={user.role}
        onClose={() => setIsTeamModalOpen(false)}
        onMembersChanged={(members) => {
          setPendingTeamCount(
            members.filter((m) => m.status === "pending").length
          );
        }}
      />
    </div>
  );
}
