"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";

export interface LustroSelectOption {
  value: string;
  label: string;
  group?: string;
  count?: number;
  dotClass?: string;
}

interface LustroSelectProps {
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  options: LustroSelectOption[];
  placeholder?: string;
  icon?: React.ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  defaultValue?: string;
}

export default function LustroSelect({
  ariaLabel,
  value,
  onChange,
  options,
  placeholder = "Pilih...",
  icon,
  searchable = false,
  searchPlaceholder = "Cari...",
  defaultValue = "ALL",
}: LustroSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(-1);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listboxId = useId();

  const selectedOption = useMemo(
    () =>
      options.find(
        (opt) => opt.value.toLowerCase() === value.toLowerCase()
      ) || options.find((opt) => opt.value === value),
    [options, value]
  );

  const isFiltered = value !== defaultValue;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.group && opt.group.toLowerCase().includes(q))
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setHighlightIdx(-1);
      return;
    }

    if (searchable) {
      const t = setTimeout(() => searchInputRef.current?.focus(), 20);
      return () => clearTimeout(t);
    }
  }, [open, searchable]);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((prev) =>
        prev < filteredOptions.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((prev) =>
        prev > 0 ? prev - 1 : filteredOptions.length - 1
      );
    } else if (e.key === "Enter" && highlightIdx >= 0) {
      e.preventDefault();
      const chosen = filteredOptions[highlightIdx];
      if (chosen) {
        onChange(chosen.value);
        setOpen(false);
      }
    }
  };

  // Kelompokkan opsi berdasarkan group sambil menjaga urutan asli
  const renderedEntries = useMemo(() => {
    const entries: Array<
      | { type: "group"; label: string }
      | { type: "option"; option: LustroSelectOption; flatIdx: number }
    > = [];
    let lastGroup: string | undefined = undefined;

    filteredOptions.forEach((opt, idx) => {
      if (opt.group && opt.group !== lastGroup) {
        entries.push({ type: "group", label: opt.group });
        lastGroup = opt.group;
      } else if (!opt.group && lastGroup !== undefined) {
        lastGroup = undefined;
      }
      entries.push({ type: "option", option: opt, flatIdx: idx });
    });

    return entries;
  }, [filteredOptions]);

  return (
    <div
      ref={containerRef}
      className="relative w-full"
      onKeyDown={handleKeyDown}
    >
      {/* Trigger Button */}
      <div
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] transition cursor-pointer select-none border ${
          open
            ? "bg-[#11192f] border-indigo-400/60 ring-2 ring-indigo-500/20 text-white"
            : isFiltered
            ? "bg-indigo-500/12 border-indigo-400/40 text-white hover:bg-indigo-500/18"
            : "bg-[#0d1220]/80 border-white/10 text-white/80 hover:border-white/22 hover:bg-[#11182c]"
        }`}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {icon && (
            <span
              className={`shrink-0 ${
                isFiltered || open ? "text-indigo-300" : "text-white/40"
              }`}
            >
              {icon}
            </span>
          )}
          {selectedOption?.dotClass && (
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${selectedOption.dotClass}`}
            />
          )}
          <span className="truncate font-medium">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>

        <span className="flex items-center gap-1 shrink-0">
          {isFiltered && (
            <button
              type="button"
              aria-label={`Reset ${ariaLabel}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange(defaultValue);
              }}
              className="p-0.5 rounded-md text-white/50 hover:text-white hover:bg-white/12 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <ChevronDown
            className={`w-4 h-4 text-white/45 transition-transform duration-200 ${
              open ? "rotate-180 text-indigo-300" : ""
            }`}
          />
        </span>
      </div>

      {/* Glassmorphic Popover Menu */}
      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 mt-2 z-50 rounded-2xl bg-[#0e1528]/98 backdrop-blur-2xl border border-white/14 shadow-[0_20px_50px_rgba(0,0,0,0.75),0_0_0_1px_rgba(99,102,241,0.12)] overflow-hidden"
        >
          {searchable && (
            <div className="p-2 border-b border-white/8 bg-[#0b1020]/70">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-white/35 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightIdx(0);
                  }}
                  placeholder={searchPlaceholder}
                  className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-white/[0.05] border border-white/10 focus:border-indigo-400/50 focus:outline-none text-xs text-white placeholder:text-white/35"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Hapus pencarian"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5 lustro-scroll">
            {renderedEntries.length === 0 ? (
              <div className="py-6 px-3 text-center text-xs text-white/40">
                Tidak ada hasil untuk &quot;{query}&quot;
              </div>
            ) : (
              renderedEntries.map((entry, idx) => {
                if (entry.type === "group") {
                  return (
                    <div
                      key={`grp-${entry.label}-${idx}`}
                      className="px-2.5 pt-2.5 pb-1 text-[10px] font-mono uppercase tracking-widest text-indigo-300/75"
                    >
                      {entry.label}
                    </div>
                  );
                }

                const opt = entry.option;
                const isSelected =
                  opt.value.toLowerCase() === value.toLowerCase();
                const isHighlighted = entry.flatIdx === highlightIdx;

                return (
                  <button
                    key={`${opt.group || ""}-${opt.value}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightIdx(entry.flatIdx)}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs text-left transition cursor-pointer ${
                      isSelected
                        ? "bg-indigo-500/20 text-white font-semibold border border-indigo-400/30"
                        : isHighlighted
                        ? "bg-white/[0.08] text-white border border-transparent"
                        : "text-white/75 hover:bg-white/[0.06] hover:text-white border border-transparent"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {opt.dotClass && (
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${opt.dotClass}`}
                        />
                      )}
                      <span className="truncate">{opt.label}</span>
                    </span>

                    <span className="flex items-center gap-1.5 shrink-0">
                      {typeof opt.count === "number" && (
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                            isSelected
                              ? "bg-indigo-400/25 text-indigo-200"
                              : "bg-white/6 text-white/45"
                          }`}
                        >
                          {opt.count}
                        </span>
                      )}
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-indigo-300" />
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
