"use client";

import React, { useEffect, useState } from "react";
import {
  ALL_PRODUCTS,
  BuyerRecord,
  FIT_LEVEL_META,
  getBuyerFitLevel,
  PIPELINE_STATUSES,
  PipelineStatus,
  SECTORS,
} from "@/lib/constants";
import { inferSectorsFromProductTags } from "@/lib/deduplication";
import { getBuyerOutreachTiming } from "@/lib/outreach-timing";
import { updateBuyerStatusOrNotes } from "@/lib/supabase";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  Globe,
  Linkedin,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Save,
  Sparkles,
  User,
  X,
} from "lucide-react";

interface BuyerDetailDrawerProps {
  buyer: BuyerRecord | null;
  currentIndex: number;
  totalCount: number;
  isAiChecking: boolean;
  onClose: () => void;
  onNavigate: (direction: "prev" | "next") => void;
  onQuickStatusChange: (buyer: BuyerRecord, newStatus: PipelineStatus) => void;
  onOpenOutreachEmail: (buyer: BuyerRecord) => void;
  onSingleAiCheck: (buyer: BuyerRecord) => void;
  onEditFull: (buyer: BuyerRecord) => void;
  onBuyerUpdated: (updated: BuyerRecord) => void;
}

export default function BuyerDetailDrawer({
  buyer,
  currentIndex,
  totalCount,
  isAiChecking,
  onClose,
  onNavigate,
  onQuickStatusChange,
  onOpenOutreachEmail,
  onSingleAiCheck,
  onEditFull,
  onBuyerUpdated,
}: BuyerDetailDrawerProps) {
  const [notesDraft, setNotesDraft] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [savedNotesFeedback, setSavedNotesFeedback] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);

  useEffect(() => {
    setNotesDraft(buyer?.notes || "");
    setSavedNotesFeedback(false);
    setNotesError(null);
  }, [buyer?.id, buyer?.notes]);

  useEffect(() => {
    if (!buyer) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      const isEditingField =
        target &&
        (target.tagName === "TEXTAREA" ||
          target.tagName === "INPUT" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (isEditingField) return;

      if (e.key === "ArrowLeft" && currentIndex > 0) {
        e.preventDefault();
        onNavigate("prev");
      } else if (e.key === "ArrowRight" && currentIndex < totalCount - 1) {
        e.preventDefault();
        onNavigate("next");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [buyer, currentIndex, totalCount, onClose, onNavigate]);

  if (!buyer) return null;

  const fitLevel = getBuyerFitLevel(buyer);
  const fitMeta = fitLevel ? FIT_LEVEL_META[fitLevel] : null;
  const officialTags = (buyer.product_tags || []).filter((t) =>
    ALL_PRODUCTS.includes(t)
  );
  const activeSectors = inferSectorsFromProductTags(officialTags, []);

  const statusMeta =
    PIPELINE_STATUSES.find((s) => s.value === buyer.pipeline_status) ||
    PIPELINE_STATUSES[0];

  const isNotesDirty = notesDraft.trim() !== (buyer.notes || "").trim();

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    setNotesError(null);
    setSavedNotesFeedback(false);
    try {
      const updated = await updateBuyerStatusOrNotes(buyer.id, {
        notes: notesDraft.trim(),
      });
      onBuyerUpdated(updated);
      setSavedNotesFeedback(true);
      setTimeout(() => setSavedNotesFeedback(false), 2500);
    } catch (err) {
      setNotesError(
        err instanceof Error ? err.message : "Gagal menyimpan catatan."
      );
    } finally {
      setSavingNotes(false);
    }
  };

  const cleanWaDigits = (buyer.whatsapp || "").replace(/\D/g, "");
  const waHref =
    cleanWaDigits.length >= 7
      ? `https://wa.me/${
          cleanWaDigits.startsWith("0")
            ? "62" + cleanWaDigits.slice(1)
            : cleanWaDigits
        }`
      : null;

  const websiteHref = buyer.website
    ? buyer.website.startsWith("http")
      ? buyer.website
      : `https://${buyer.website}`
    : null;

  const linkedinHref = buyer.linkedin_url
    ? buyer.linkedin_url.startsWith("http")
      ? buyer.linkedin_url
      : `https://${buyer.linkedin_url}`
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="buyer-drawer-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      {/* Slide-over Panel */}
      <aside className="relative z-10 w-full max-w-xl h-full bg-[#0d1323] border-l border-white/12 shadow-[0_0_80px_rgba(0,0,0,0.85)] flex flex-col">
        {/* Top Bar with Prev/Next Navigation */}
        <div className="px-6 py-4 border-b border-white/8 bg-[#10172b] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentIndex <= 0}
              onClick={() => onNavigate("prev")}
              title="Perusahaan sebelumnya (Panah Kiri)"
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/12 text-white/70 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-mono text-white/50 px-1">
              {currentIndex + 1} / {totalCount}
            </span>
            <button
              type="button"
              disabled={currentIndex >= totalCount - 1}
              onClick={() => onNavigate("next")}
              title="Perusahaan berikutnya (Panah Kanan)"
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/12 text-white/70 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSingleAiCheck(buyer)}
              disabled={isAiChecking}
              title="Cek website & kecocokan produk otomatis"
              className="py-1.5 px-3 rounded-lg text-xs font-medium bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 border border-indigo-400/30 transition cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {isAiChecking ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>Cek Otomatis</span>
            </button>

            <button
              type="button"
              onClick={() => onEditFull(buyer)}
              className="py-1.5 px-3 rounded-lg text-xs font-medium bg-white/6 hover:bg-white/12 text-white/80 border border-white/10 transition cursor-pointer inline-flex items-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup panel detail"
              className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Company Header */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {fitMeta && (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] border ${fitMeta.badgeClass}`}
                >
                  {fitMeta.label}
                </span>
              )}
              {officialTags.length === 0 &&
                buyer.pipeline_status !== "Tidak Cocok" && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-amber-500/10 text-amber-300 border border-amber-400/25">
                    Perlu Cek Produk
                  </span>
                )}
            </div>

            <h2
              id="buyer-drawer-title"
              className="font-display text-xl font-semibold text-white leading-snug"
            >
              {buyer.company_name}
            </h2>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/50">
              {(buyer.country || buyer.city) && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-white/35" />
                  {[buyer.city, buyer.country].filter(Boolean).join(", ")}
                </span>
              )}
              {buyer.company_domain && (
                <span className="inline-flex items-center gap-1 font-mono">
                  <Globe className="w-3.5 h-3.5 text-white/35" />
                  {buyer.company_domain}
                </span>
              )}
            </div>
          </div>

          {/* Primary Action Buttons */}
          <div className="flex flex-wrap gap-2">
            {buyer.email && (
              <a
                href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
                  buyer.email.trim()
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onOpenOutreachEmail(buyer)}
                className="py-2 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-semibold text-xs transition cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Kirim Email (Gmail)</span>
              </a>
            )}

            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2 px-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-400/30 text-xs font-medium transition inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </a>
            )}

            {websiteHref && (
              <a
                href={websiteHref}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2 px-3.5 rounded-xl bg-white/6 hover:bg-white/12 text-white/85 border border-white/12 text-xs font-medium transition inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Website</span>
              </a>
            )}

            {linkedinHref && (
              <a
                href={linkedinHref}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2 px-3.5 rounded-xl bg-white/6 hover:bg-white/12 text-white/85 border border-white/12 text-xs font-medium transition inline-flex items-center gap-1.5"
              >
                <Linkedin className="w-3.5 h-3.5" />
                <span>LinkedIn</span>
              </a>
            )}
          </div>

          {/* Rekomendasi Waktu Kirim Email (Berdasarkan Zona Waktu Lokal) */}
          {(() => {
            const timing = getBuyerOutreachTiming(buyer.country, buyer.city);
            if (!timing) return null;
            return (
              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/8 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-label text-[11px] text-white/50">
                    WAKTU KIRIM EMAIL
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border inline-flex items-center gap-1.5 ${timing.badgeClass}`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${timing.dotClass}`}
                    />
                    <span>{timing.statusLabel}</span>
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs pt-0.5">
                  <div className="p-2.5 rounded-xl bg-white/[0.025] border border-white/6">
                    <div className="text-[10px] text-white/40 uppercase font-mono">
                      Waktu Lokal Sekarang
                    </div>
                    <div className="text-white/90 font-medium mt-0.5">
                      {timing.localDayName}, {timing.localTimeStr}
                    </div>
                    <div className="text-[11px] text-white/40 mt-0.5">
                      {timing.offsetFromWibLabel}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white/[0.025] border border-white/6">
                    <div className="text-[10px] text-white/40 uppercase font-mono">
                      Rekomendasi Kirim (WIB)
                    </div>
                    <div className="text-emerald-300 font-medium mt-0.5">
                      {timing.wibWorkWindow}
                    </div>
                    <div className="text-[11px] text-white/45 mt-0.5">
                      Pagi lokal: {timing.wibPrimeWindow}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-white/40 flex items-center justify-between">
                  <span>Hari kerja: {timing.workdaysLabel}</span>
                  <span className="font-mono text-[10px]">{timing.timeZone}</span>
                </div>
              </div>
            );
          })()}

          {/* Pipeline Status & Email Timestamp */}
          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/8 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono-label text-[11px] text-white/50">
                STATUS PIPELINE
              </span>
              {buyer.last_email_at ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-cyan-300">
                  <Clock className="w-3 h-3" />
                  Di-email:{" "}
                  {new Date(buyer.last_email_at).toLocaleString("id-ID")}
                </span>
              ) : (
                <span className="text-[11px] text-white/35">
                  Belum pernah di-email
                </span>
              )}
            </div>

            <select
              aria-label={`Ubah status pipeline untuk ${buyer.company_name}`}
              value={buyer.pipeline_status}
              onChange={(e) =>
                onQuickStatusChange(buyer, e.target.value as PipelineStatus)
              }
              className={`w-full px-3 py-2 rounded-xl text-xs font-medium border cursor-pointer focus:outline-none ${statusMeta.colorClass}`}
            >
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
          </div>

          {/* FULL NOTES SECTION — Large, Comfortable, Directly Editable */}
          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/8 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="drawer-notes-textarea"
                className="font-mono-label text-[11px] text-white/60"
              >
                NOTES / DESKRIPSI PERUSAHAAN
              </label>

              <div className="flex items-center gap-2">
                {savedNotesFeedback && (
                  <span className="text-[11px] text-emerald-300 inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    Tersimpan
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleSaveNotes}
                  disabled={!isNotesDirty || savingNotes}
                  className={`py-1 px-2.5 rounded-lg text-[11px] font-semibold transition inline-flex items-center gap-1 ${
                    isNotesDirty
                      ? "bg-indigo-500 hover:bg-indigo-400 text-white cursor-pointer"
                      : "bg-white/5 text-white/30 cursor-not-allowed"
                  }`}
                >
                  {savingNotes ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Save className="w-3 h-3" />
                  )}
                  <span>Simpan Catatan</span>
                </button>
              </div>
            </div>

            <textarea
              id="drawer-notes-textarea"
              rows={7}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder="Belum ada catatan. Tulis deskripsi perusahaan, hasil riset, atau progres negosiasi di sini..."
              className="w-full rounded-xl bg-[#090e1b] border border-white/10 focus:border-indigo-400/50 focus:outline-none px-3.5 py-3 text-sm text-white/90 leading-relaxed resize-y"
            />

            {notesError && (
              <p className="text-xs text-rose-300">{notesError}</p>
            )}
          </div>

          {/* Sectors & Products */}
          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/8 space-y-3">
            <div className="font-mono-label text-[11px] text-white/50">
              SEKTOR &amp; PRODUK RELEVAN
            </div>

            {activeSectors.length > 0 || officialTags.length > 0 ? (
              <div className="space-y-2.5">
                {activeSectors.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {activeSectors.map((sec) => {
                      const isBumi = sec === "Bumi Sari Lokal";
                      return (
                        <span
                          key={sec}
                          className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${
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
                  <div className="flex flex-wrap gap-1.5">
                    {officialTags.map((tag) => (
                      <span
                        key={tag}
                        className="px-2.5 py-1 rounded-lg text-xs bg-white/6 text-white/85 border border-white/10"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-white/40">
                Belum ada produk resmi terpilih. Klik <strong>Cek Otomatis</strong>{" "}
                atau <strong>Edit</strong> untuk memilih produk.
              </p>
            )}
          </div>

          {/* Contact Information */}
          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/8 space-y-2.5">
            <div className="font-mono-label text-[11px] text-white/50">
              INFORMASI KONTAK
            </div>
            <dl className="grid grid-cols-1 gap-2 text-xs">
              <div className="flex items-start justify-between gap-3 py-1 border-b border-white/5">
                <dt className="text-white/45 inline-flex items-center gap-1.5 shrink-0">
                  <User className="w-3.5 h-3.5" /> PIC
                </dt>
                <dd className="text-white/90 text-right">
                  {buyer.pic_name || "—"}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 py-1 border-b border-white/5">
                <dt className="text-white/45 inline-flex items-center gap-1.5 shrink-0">
                  <Mail className="w-3.5 h-3.5" /> Email
                </dt>
                <dd className="text-white/90 text-right break-all">
                  {buyer.email || "—"}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 py-1 border-b border-white/5">
                <dt className="text-white/45 inline-flex items-center gap-1.5 shrink-0">
                  <MessageCircle className="w-3.5 h-3.5" /> WhatsApp / Telp
                </dt>
                <dd className="text-emerald-300/90 font-mono text-right">
                  {buyer.whatsapp || "—"}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 py-1 border-b border-white/5">
                <dt className="text-white/45 shrink-0">Website</dt>
                <dd className="text-indigo-300 text-right break-all">
                  {websiteHref ? (
                    <a
                      href={websiteHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                    >
                      {buyer.website}
                    </a>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              {buyer.social_media && (
                <div className="flex items-start justify-between gap-3 py-1 border-b border-white/5">
                  <dt className="text-white/45 shrink-0">Social Media</dt>
                  <dd className="text-white/80 text-right break-all">
                    {buyer.social_media}
                  </dd>
                </div>
              )}
              <div className="flex items-start justify-between gap-3 pt-1 text-[11px] text-white/35">
                <dt>Diinput / Diperbarui</dt>
                <dd className="text-right">
                  {buyer.created_at
                    ? new Date(buyer.created_at).toLocaleDateString("id-ID", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })
                    : "—"}
                  {buyer.created_by ? ` • ${buyer.created_by}` : ""}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </aside>
    </div>
  );
}
