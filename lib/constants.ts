export type SectorName = "Bumi Sari Lokal" | "Karaya Living";

export type FitLevel = "Sangat Cocok" | "Cocok" | "Tidak Cocok";
export type AiVerdict = FitLevel | "Perlu Cek Manual";
export type AiConfidence = "Tinggi" | "Sedang" | "Rendah";

export type PipelineStatus =
  | "New Lead"
  | "Cold Outreach Sent"
  | "Email 2"
  | "Email 3"
  | "Email 4"
  | "Sample Requested"
  | "Negotiation"
  | "Deal / Active Buyer"
  | "Not Interested"
  | "Email Diblokir / Ditolak"
  | "Tidak Cocok"
  | "Visited Booth / Warm"; // Backwards compatibility untuk data warisan di database

export interface BuyerRecord {
  id: string;
  company_name: string;
  normalized_name: string;
  company_domain: string | null;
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
  ai_summary?: string | null;
  ai_checked_at?: string | null;
  ai_provider?: string | null;
  notes: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export const SECTORS: {
  id: SectorName;
  label: string;
  subtitle: string;
  badgeClass: string;
  products: string[];
}[] = [
  {
    id: "Bumi Sari Lokal",
    label: "Bumi Sari Lokal",
    subtitle: "F&B / Natural Ingredients",
    badgeClass:
      "bg-indigo-500/12 text-indigo-200 border-indigo-400/25",
    products: [
      "Virgin Coconut Oil (VCO)",
      "RBD Coconut Oil",
      "Liquid Stevia",
      "Liquid Cassava Sugar",
      "Apple Cider Vinegar",
      "Noni Vinegar",
      "Herbs & Roots Tea",
      "Bitter Black Honey",
      "Red Yeast Rice & Date Honey",
      "Kapok Flower Honey",
      "Extra Olive Oil",
    ],
  },
  {
    id: "Karaya Living",
    label: "Karaya Living",
    subtitle: "Homeware / Wooden Craft",
    badgeClass:
      "bg-pink-500/12 text-pink-200 border-pink-400/25",
    products: [
      "Cutting Boards",
      "Cooking Spatulas & Utensils",
      "Wooden Spoons & Tongs",
      "Plates & Salad Bowls",
      "Serving Trays",
      "Egg & Cutting Board Holders",
      "Custom Woodenware",
    ],
  },
];

export const BUMI_SARI_PRODUCTS = SECTORS[0].products;
export const KARAYA_LIVING_PRODUCTS = SECTORS[1].products;
export const ALL_PRODUCTS = [...BUMI_SARI_PRODUCTS, ...KARAYA_LIVING_PRODUCTS];

export const PIPELINE_STATUSES: {
  value: PipelineStatus;
  label: string;
  colorClass: string;
  dotColor: string;
}[] = [
  {
    value: "New Lead",
    label: "New Lead",
    colorClass: "bg-white/6 text-white/80 border-white/12",
    dotColor: "bg-white/50",
  },
  {
    value: "Cold Outreach Sent",
    label: "Cold Outreach Sent",
    colorClass: "bg-cyan-500/12 text-cyan-200 border-cyan-400/25",
    dotColor: "bg-cyan-400",
  },
  {
    value: "Email 2",
    label: "Email 2",
    colorClass: "bg-sky-500/12 text-sky-200 border-sky-400/25",
    dotColor: "bg-sky-400",
  },
  {
    value: "Email 3",
    label: "Email 3",
    colorClass: "bg-blue-500/12 text-blue-200 border-blue-400/25",
    dotColor: "bg-blue-400",
  },
  {
    value: "Email 4",
    label: "Email 4",
    colorClass: "bg-purple-500/12 text-purple-200 border-purple-400/25",
    dotColor: "bg-purple-400",
  },
  {
    value: "Sample Requested",
    label: "Sample Requested",
    colorClass: "bg-pink-500/12 text-pink-200 border-pink-400/25",
    dotColor: "bg-pink-400",
  },
  {
    value: "Negotiation",
    label: "Negotiation",
    colorClass: "bg-indigo-500/15 text-indigo-200 border-indigo-400/30",
    dotColor: "bg-indigo-400",
  },
  {
    value: "Deal / Active Buyer",
    label: "Deal / Active Buyer",
    colorClass: "bg-emerald-500/15 text-emerald-200 border-emerald-400/30",
    dotColor: "bg-emerald-400",
  },
  {
    value: "Not Interested",
    label: "Not Interested",
    colorClass: "bg-rose-500/12 text-rose-300 border-rose-400/20",
    dotColor: "bg-rose-400",
  },
  {
    value: "Email Diblokir / Ditolak",
    label: "Email Diblokir / Ditolak",
    colorClass: "bg-red-500/15 text-red-300 border-red-500/30",
    dotColor: "bg-red-500",
  },
  {
    value: "Tidak Cocok",
    label: "Tidak Cocok",
    colorClass: "bg-zinc-500/15 text-zinc-300 border-zinc-400/25",
    dotColor: "bg-zinc-400",
  },
];

export const FIT_LEVEL_META: Record<
  FitLevel,
  { label: string; badgeClass: string; icon: string }
> = {
  "Sangat Cocok": {
    label: "Sangat Cocok",
    badgeClass:
      "bg-emerald-500/15 text-emerald-300 border-emerald-400/35 font-semibold",
    icon: "★",
  },
  Cocok: {
    label: "Cocok",
    badgeClass: "bg-cyan-500/12 text-cyan-200 border-cyan-400/30 font-medium",
    icon: "✓",
  },
  "Tidak Cocok": {
    label: "Tidak Cocok",
    badgeClass: "bg-rose-500/12 text-rose-300 border-rose-400/25 font-medium",
    icon: "✕",
  },
};

/**
 * Mengembalikan label kecocokan perusahaan ("Sangat Cocok" | "Cocok" | "Tidak Cocok" | null)
 * tanpa tulisan "AI", kompatibel dengan data lama (Cocok + Tinggi => Sangat Cocok).
 */
export function getBuyerFitLevel(buyer: BuyerRecord): FitLevel | null {
  if (
    buyer.ai_verdict === "Tidak Cocok" ||
    buyer.pipeline_status === "Tidak Cocok"
  ) {
    return "Tidak Cocok";
  }
  if (buyer.ai_verdict === "Sangat Cocok") {
    return "Sangat Cocok";
  }
  if (buyer.ai_verdict === "Cocok") {
    return buyer.ai_confidence === "Tinggi" ? "Sangat Cocok" : "Cocok";
  }
  return null;
}
