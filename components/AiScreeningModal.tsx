"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AiVerdict, BuyerRecord } from "@/lib/constants";
import { AiAnalysisOutputItem, ProviderStatusInfo } from "@/lib/ai-providers";
import { applyAiBuyerAnalysis, supabase } from "@/lib/supabase";
import {
  AlertTriangle,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";

interface AiScreeningModalProps {
  isOpen: boolean;
  allBuyers: BuyerRecord[];
  filteredBuyers: BuyerRecord[];
  isBuyerVerifiedFn: (b: BuyerRecord) => boolean;
  onClose: () => void;
  onBuyerUpdated: (updated: BuyerRecord) => void;
}

interface ScreeningLogItem {
  id: string;
  company_name: string;
  verdict: AiVerdict;
  confidence: string;
  products: string[];
  summary: string;
  reason: string;
  provider: string;
}

type ScopeMode = "unchecked" | "filtered_unchecked" | "manual_retry";

const CHUNK_SIZE = 5;
const DELAY_BETWEEN_CHUNKS_MS = 2200;

export default function AiScreeningModal({
  isOpen,
  allBuyers,
  filteredBuyers,
  isBuyerVerifiedFn,
  onClose,
  onBuyerUpdated,
}: AiScreeningModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const stopRequestedRef = useRef(false);

  const [checkingConfig, setCheckingConfig] = useState(false);
  const [providers, setProviders] = useState<ProviderStatusInfo[]>([]);
  const [isConfigured, setIsConfigured] = useState<boolean | null>(null);
  const [runtimeEnv, setRuntimeEnv] = useState<string>("");
  const [configError, setConfigError] = useState<string | null>(null);

  const [scopeMode, setScopeMode] = useState<ScopeMode>("unchecked");
  const [maxCount, setMaxCount] = useState<number>(25);

  const [running, setRunning] = useState(false);
  const [pausedNotice, setPausedNotice] = useState<string | null>(null);
  const [migrationNotice, setMigrationNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [totalPlanned, setTotalPlanned] = useState(0);
  const [processedCount, setProcessedCount] = useState(0);
  const [activeProviderLabel, setActiveProviderLabel] = useState<string>("");
  const [logs, setLogs] = useState<ScreeningLogItem[]>([]);

  const uncheckedAll = useMemo(
    () =>
      allBuyers.filter(
        (b) =>
          b.pipeline_status === "New Lead" &&
          !isBuyerVerifiedFn(b) &&
          !b.ai_checked_at
      ),
    [allBuyers, isBuyerVerifiedFn]
  );

  const uncheckedFiltered = useMemo(
    () =>
      filteredBuyers.filter(
        (b) =>
          b.pipeline_status === "New Lead" &&
          !isBuyerVerifiedFn(b) &&
          !b.ai_checked_at
      ),
    [filteredBuyers, isBuyerVerifiedFn]
  );

  const manualRetryList = useMemo(
    () =>
      allBuyers.filter(
        (b) =>
          b.pipeline_status === "New Lead" &&
          (b.ai_verdict === "Perlu Cek Manual" || !isBuyerVerifiedFn(b))
      ),
    [allBuyers, isBuyerVerifiedFn]
  );

  const selectedPool = useMemo(() => {
    if (scopeMode === "filtered_unchecked") return uncheckedFiltered;
    if (scopeMode === "manual_retry") return manualRetryList;
    return uncheckedAll;
  }, [scopeMode, uncheckedAll, uncheckedFiltered, manualRetryList]);

  const effectiveQueue = useMemo(() => {
    if (maxCount <= 0) return selectedPool;
    return selectedPool.slice(0, maxCount);
  }, [selectedPool, maxCount]);

  const getAuthHeaders = async (forceRefresh = false): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (supabase) {
      if (forceRefresh) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (refreshed?.session?.access_token) {
          headers.Authorization = `Bearer ${refreshed.session.access_token}`;
          return headers;
        }
      }
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
    return headers;
  };

  const loadProviderStatus = async () => {
    setCheckingConfig(true);
    setConfigError(null);
    try {
      let headers = await getAuthHeaders(false);
      let res = await fetch("/api/ai-analyze-buyers", {
        method: "GET",
        headers,
        cache: "no-store",
      });
      if (res.status === 401 && supabase) {
        headers = await getAuthHeaders(true);
        res = await fetch("/api/ai-analyze-buyers", {
          method: "GET",
          headers,
          cache: "no-store",
        });
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Gagal mengecek status konfigurasi AI.");
      }
      setIsConfigured(Boolean(data.configured));
      setProviders(Array.isArray(data.providers) ? data.providers : []);
      setRuntimeEnv(typeof data.runtimeEnv === "string" ? data.runtimeEnv : "");
    } catch (err) {
      setConfigError(
        err instanceof Error ? err.message : "Gagal terhubung ke API AI."
      );
      setIsConfigured(null);
    } finally {
      setCheckingConfig(false);
    }
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      setErrorMsg(null);
      setPausedNotice(null);
      dialog.showModal();
      loadProviderStatus();
    } else if (!isOpen && dialog.open) {
      stopRequestedRef.current = true;
      dialog.close();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleNativeClose = () => {
      stopRequestedRef.current = true;
      setRunning(false);
      onClose();
    };
    dialog.addEventListener("close", handleNativeClose);
    return () => dialog.removeEventListener("close", handleNativeClose);
  }, [onClose]);

  const stats = useMemo(() => {
    let sangatCocok = 0;
    let cocok = 0;
    let tidakCocok = 0;
    let manual = 0;
    for (const item of logs) {
      if (item.verdict === "Sangat Cocok") sangatCocok++;
      else if (item.verdict === "Cocok") cocok++;
      else if (item.verdict === "Tidak Cocok") tidakCocok++;
      else manual++;
    }
    return { sangatCocok, cocok, tidakCocok, manual };
  }, [logs]);

  const handleStartScreening = async () => {
    if (effectiveQueue.length === 0) return;

    stopRequestedRef.current = false;
    setRunning(true);
    setErrorMsg(null);
    setPausedNotice(null);
    setMigrationNotice(null);
    setLogs([]);
    setTotalPlanned(effectiveQueue.length);
    setProcessedCount(0);
    setActiveProviderLabel("");

    const queueSnapshot = [...effectiveQueue];
    let doneSoFar = 0;

    try {
      const headers = await getAuthHeaders();

      for (let i = 0; i < queueSnapshot.length; i += CHUNK_SIZE) {
        if (stopRequestedRef.current) {
          setPausedNotice(
            `Proses dijeda oleh pengguna. ${doneSoFar} data sudah tersimpan aman ke database.`
          );
          break;
        }

        const chunk = queueSnapshot.slice(i, i + CHUNK_SIZE);
        const payload = {
          buyers: chunk.map((b) => ({
            id: b.id,
            company_name: b.company_name,
            country: b.country,
            city: b.city,
            website: b.website,
            email: b.email,
            whatsapp: b.whatsapp || "",
            company_domain: b.company_domain,
          })),
        };

        const res = await fetch("/api/ai-analyze-buyers", {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
        });

        const data = await res.json();

        if (!res.ok) {
          if (res.status === 429 || data?.code === "QUOTA_EXCEEDED") {
            setPausedNotice(
              `${data?.error || "Kuota AI sedang tercapai."} ${doneSoFar} dari ${
                queueSnapshot.length
              } data sudah tersimpan aman — sisanya tetap bertanda Belum Dicek dan bisa dilanjutkan nanti.`
            );
            break;
          }
          throw new Error(data?.error || `Gagal memproses batch (${res.status})`);
        }

        if (data?.providerUsed) {
          setActiveProviderLabel(data.providerUsed);
        }

        const results: AiAnalysisOutputItem[] = Array.isArray(data?.results)
          ? data.results
          : [];

        const chunkById = new Map(chunk.map((b) => [b.id, b]));

        for (const item of results) {
          const original = chunkById.get(item.id);
          if (!original) continue;

          try {
            const { record, migrationNotice: notice } =
              await applyAiBuyerAnalysis(original, {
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

            if (notice) setMigrationNotice(notice);
            onBuyerUpdated(record);
            doneSoFar++;
            setProcessedCount(doneSoFar);

            setLogs((prev) => [
              {
                id: original.id,
                company_name: original.company_name,
                verdict: item.verdict,
                confidence: item.confidence,
                products: item.product_tags,
                summary: item.summary,
                reason: item.reason,
                provider: item.provider,
              },
              ...prev,
            ]);
          } catch (saveErr) {
            doneSoFar++;
            setProcessedCount(doneSoFar);
            setLogs((prev) => [
              {
                id: original.id,
                company_name: original.company_name,
                verdict: "Perlu Cek Manual",
                confidence: "Rendah",
                products: [],
                summary: "Gagal menyimpan hasil AI ke database",
                reason:
                  saveErr instanceof Error ? saveErr.message : "Error simpan",
                provider: item.provider,
              },
              ...prev,
            ]);
          }
        }

        // Beri jeda singkat antar batch agar aman dari batas RPM Free Tier
        if (i + CHUNK_SIZE < queueSnapshot.length && !stopRequestedRef.current) {
          await new Promise((resolve) =>
            setTimeout(resolve, DELAY_BETWEEN_CHUNKS_MS)
          );
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Terjadi kesalahan saat analisis AI."
      );
    } finally {
      setRunning(false);
    }
  };

  const handleStop = () => {
    stopRequestedRef.current = true;
  };

  const progressPercent =
    totalPlanned > 0 ? Math.min(100, Math.round((processedCount / totalPlanned) * 100)) : 0;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="ai-screening-title"
      className="m-auto w-[96vw] max-w-3xl max-h-[92vh] rounded-[28px] bg-[#0e1424] border border-white/12 text-white p-0 shadow-[0_30px_90px_rgba(0,0,0,0.8)] overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-white/8 bg-[#101628]">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h2
              id="ai-screening-title"
              className="font-display text-lg font-medium text-white"
            >
              Auto-Screening Buyer
            </h2>
            <p className="text-xs text-white/45">
              Membaca website asli perusahaan → klasifikasi sektor, produk &amp; ringkasan otomatis
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (running) stopRequestedRef.current = true;
            dialogRef.current?.close();
          }}
          aria-label="Tutup modal AI Screening"
          className="p-2 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="p-6 overflow-y-auto max-h-[calc(92vh-140px)] space-y-5">
        {/* Status Provider AI */}
        <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/8 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono-label text-white/55 text-[11px]">
                STATUS SERVER PENGECEKAN
              </span>
              {runtimeEnv && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/6 text-white/55 border border-white/10">
                  env: {runtimeEnv}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={loadProviderStatus}
              disabled={checkingConfig || running}
              className="text-xs text-indigo-300 hover:text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checkingConfig ? "animate-spin" : ""}`}
              />
              <span>Cek Ulang</span>
            </button>
          </div>

          {checkingConfig ? (
            <div className="text-xs text-white/45">Mengecek API Key di server...</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {providers.map((p, idx) => (
                <div
                  key={p.id}
                  className={`px-3 py-1.5 rounded-xl text-xs border flex items-center gap-2 ${
                    p.configured
                      ? "bg-emerald-500/10 border-emerald-400/25 text-emerald-200"
                      : "bg-white/[0.02] border-white/10 text-white/40"
                  }`}
                >
                  <span className="font-mono text-[10px] opacity-60">
                    #{idx + 1}
                  </span>
                  <span className="font-medium">{p.label}</span>
                  <span className="text-[10px] font-mono opacity-75">
                    {p.configured ? `Aktif (${p.model})` : "Belum dipasang"}
                  </span>
                </div>
              ))}
            </div>
          )}

          {configError && (
            <div className="mt-2 p-3 rounded-xl bg-rose-500/12 border border-rose-400/30 text-xs text-rose-200 flex items-start gap-2">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{configError}</span>
            </div>
          )}

          {isConfigured === false && !checkingConfig && !configError && (
            <div className="mt-2 p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/25 text-xs text-amber-100 space-y-1.5">
              <div className="font-semibold text-amber-200 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>API Key AI belum terbaca oleh server ({runtimeEnv || "unknown"})</span>
              </div>
              {runtimeEnv === "preview" && (
                <p className="text-amber-200 font-medium">
                  Anda sedang membuka deployment <strong>Preview</strong> Vercel!
                  Pastikan di Vercel Settings → Environment Variables,{" "}
                  <code>GEMINI_API_KEY</code> &amp; <code>GROQ_API_KEY</code>{" "}
                  juga dicentang untuk <strong>Preview</strong> (bukan hanya Production),
                  atau buka domain Production utama Anda.
                </p>
              )}
              <p className="text-amber-100/80 leading-relaxed">
                <strong>Di Lokal:</strong> pastikan API Key ada di{" "}
                <code className="px-1.5 py-0.5 rounded bg-black/30 font-mono">
                  .env.local
                </code>{" "}
                lalu restart server (
                <code className="px-1.5 py-0.5 rounded bg-black/30 font-mono">
                  npm run dev
                </code>
                ).
                <br />
                <strong>Di Vercel:</strong> setelah menambah Environment Variable,
                wajib klik <strong>Deployments → Redeploy</strong> (matikan
                &quot;Use existing Build Cache&quot;) agar API Key aktif.
              </p>
              <ul className="list-disc pl-5 text-amber-100/80 space-y-0.5 font-mono text-[11px]">
                <li>GEMINI_API_KEY=... (aistudio.google.com/apikey)</li>
                <li>GROQ_API_KEY=... (console.groq.com/keys)</li>
                <li>OPENROUTER_API_KEY=... (openrouter.ai/keys)</li>
              </ul>
            </div>
          )}
        </div>

        {/* Pengaturan Batch */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label
              htmlFor="ai-scope-select"
              className="block font-mono-label text-white/55 text-[11px]"
            >
              DATA YANG AKAN DICEK
            </label>
            <select
              id="ai-scope-select"
              value={scopeMode}
              disabled={running}
              onChange={(e) => setScopeMode(e.target.value as ScopeMode)}
              className="input-lustro w-full text-xs"
            >
              <option value="unchecked">
                Semua New Lead Belum Dicek ({uncheckedAll.length} perusahaan)
              </option>
              <option value="filtered_unchecked">
                Sesuai Filter Tabel Saat Ini ({uncheckedFiltered.length} perusahaan)
              </option>
              <option value="manual_retry">
                Cek Ulang &quot;Perlu Cek Manual&quot; / Belum Terverifikasi (
                {manualRetryList.length} perusahaan)
              </option>
            </select>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="ai-limit-select"
              className="block font-mono-label text-white/55 text-[11px]"
            >
              JUMLAH PROSES PER SESI (5 WEB / REQUEST)
            </label>
            <select
              id="ai-limit-select"
              value={maxCount}
              disabled={running}
              onChange={(e) => setMaxCount(Number(e.target.value))}
              className="input-lustro w-full text-xs"
            >
              <option value={10}>10 perusahaan (2 batch — tes cepat)</option>
              <option value={25}>25 perusahaan (5 batch — rekomendasi)</option>
              <option value={50}>50 perusahaan (10 batch)</option>
              <option value={0}>
                Semua ({selectedPool.length} perusahaan — ~
                {Math.ceil(selectedPool.length / CHUNK_SIZE)} batch)
              </option>
            </select>
          </div>
        </div>

        {/* Aturan Keamanan Ringkas */}
        <div className="text-[11px] text-white/45 bg-white/[0.02] border border-white/6 rounded-xl px-3.5 py-2.5 leading-relaxed">
          <strong className="text-white/70">Pengaman aktif:</strong> Server membaca isi website asli setiap buyer. Jika website gagal dibuka / diblokir Cloudflare, sistem <strong>tidak menebak</strong> dan langsung menandai <em>Perlu Cek Manual</em>. Hasil tersimpan ke database per 5 perusahaan sehingga aman dijeda kapan saja.
        </div>

        {/* Progress Bar */}
        {(running || totalPlanned > 0) && (
          <div className="p-4 rounded-2xl bg-indigo-500/[0.06] border border-indigo-400/20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-white">
                  Progres: {processedCount} / {totalPlanned} ({progressPercent}%)
                </span>
                {activeProviderLabel && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
                    {activeProviderLabel}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <span className="text-emerald-300">
                  ★ Sangat Cocok: <strong>{stats.sangatCocok}</strong>
                </span>
                <span className="text-cyan-200">
                  ✓ Cocok: <strong>{stats.cocok}</strong>
                </span>
                <span className="text-rose-300">
                  ✕ Tidak Cocok: <strong>{stats.tidakCocok}</strong>
                </span>
                <span className="text-amber-300">
                  ⚠ Cek Manual: <strong>{stats.manual}</strong>
                </span>
              </div>
            </div>

            <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-400 via-cyan-400 to-emerald-400 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Alerts */}
        {pausedNotice && (
          <div className="p-3.5 rounded-xl bg-amber-500/12 border border-amber-400/30 text-xs text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{pausedNotice}</span>
          </div>
        )}

        {migrationNotice && (
          <div className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-400/25 text-xs text-cyan-200">
            {migrationNotice}
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-500/12 border border-rose-400/30 text-xs text-rose-200 flex items-start gap-2.5">
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Live Logs */}
        {logs.length > 0 && (
          <div className="space-y-2">
            <div className="font-mono-label text-white/45 text-[11px]">
              HASIL TERBARU ({logs.length})
            </div>
            <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
              {logs.map((log) => (
                <div
                  key={`${log.id}-${log.provider}`}
                  className="p-3 rounded-xl bg-white/[0.03] border border-white/8 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-white truncate">
                      {log.company_name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          log.verdict === "Sangat Cocok"
                            ? "bg-emerald-500/15 text-emerald-300 border-emerald-400/35"
                            : log.verdict === "Cocok"
                            ? "bg-cyan-500/12 text-cyan-200 border-cyan-400/30"
                            : log.verdict === "Tidak Cocok"
                            ? "bg-rose-500/12 text-rose-300 border-rose-400/25"
                            : "bg-amber-500/15 text-amber-200 border-amber-400/30"
                        }`}
                      >
                        {log.verdict === "Sangat Cocok"
                          ? "★ Sangat Cocok"
                          : log.verdict === "Cocok"
                          ? "✓ Cocok"
                          : log.verdict === "Tidak Cocok"
                          ? "✕ Tidak Cocok"
                          : "⚠ Perlu Cek Manual"}
                      </span>
                    </div>
                  </div>
                  <p className="text-white/65 leading-snug">
                    {log.summary} — <span className="text-white/45">{log.reason}</span>
                  </p>
                  {log.products.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {log.products.map((prod) => (
                        <span
                          key={prod}
                          className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-200 text-[10px] border border-indigo-400/20"
                        >
                          {prod}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-white/8 bg-[#101628]">
        <div className="text-xs text-white/45">
          {running
            ? "Sedang membaca website & menganalisis..."
            : effectiveQueue.length > 0
            ? `Siap memproses ${effectiveQueue.length} perusahaan (~${Math.ceil(
                effectiveQueue.length / CHUNK_SIZE
              )} batch).`
            : "Semua data pada filter ini sudah dicek."}
        </div>

        <div className="flex items-center gap-2">
          {running ? (
            <button
              type="button"
              onClick={handleStop}
              className="py-2 px-4 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 border border-amber-400/35 text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>Jeda / Berhenti</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="btn-lustro-secondary text-xs py-2 px-4"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={handleStartScreening}
                disabled={effectiveQueue.length === 0 || isConfigured === false}
                className="py-2 px-4 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 shadow-lg shadow-indigo-500/25"
              >
                {processedCount > 0 && processedCount === totalPlanned ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>
                  Mulai Cek Otomatis ({effectiveQueue.length})
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
