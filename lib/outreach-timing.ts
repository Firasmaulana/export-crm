export type OutreachTimeStatus = "ACTIVE" | "UPCOMING" | "OUTSIDE" | "WEEKEND";

export interface OutreachTimingInfo {
  timeZone: string;
  status: OutreachTimeStatus;
  statusLabel: string;
  dotClass: string;
  textClass: string;
  badgeClass: string;
  localTimeStr: string;
  localDayName: string;
  wibWorkWindow: string;
  wibPrimeWindow: string;
  workdaysLabel: string;
  offsetFromWibLabel: string;
}

interface CountryTzConfig {
  tz: string;
  workweek?: "sun_thu" | "mon_fri";
}

// Pemetaan negara & wilayah umum (Bahasa Inggris & Indonesia) ke IANA Timezone
const COUNTRY_TIMEZONES: Record<string, CountryTzConfig> = {
  // Timur Tengah & Afrika Utara (banyak yang Minggu–Kamis)
  egypt: { tz: "Africa/Cairo", workweek: "sun_thu" },
  mesir: { tz: "Africa/Cairo", workweek: "sun_thu" },
  cairo: { tz: "Africa/Cairo", workweek: "sun_thu" },
  "saudi arabia": { tz: "Asia/Riyadh", workweek: "sun_thu" },
  "arab saudi": { tz: "Asia/Riyadh", workweek: "sun_thu" },
  ksa: { tz: "Asia/Riyadh", workweek: "sun_thu" },
  qatar: { tz: "Asia/Qatar", workweek: "sun_thu" },
  kuwait: { tz: "Asia/Kuwait", workweek: "sun_thu" },
  oman: { tz: "Asia/Muscat", workweek: "sun_thu" },
  bahrain: { tz: "Asia/Bahrain", workweek: "sun_thu" },
  jordan: { tz: "Asia/Amman", workweek: "sun_thu" },
  yordania: { tz: "Asia/Amman", workweek: "sun_thu" },
  iraq: { tz: "Asia/Baghdad", workweek: "sun_thu" },
  irak: { tz: "Asia/Baghdad", workweek: "sun_thu" },
  israel: { tz: "Asia/Jerusalem", workweek: "sun_thu" },
  algeria: { tz: "Africa/Algiers", workweek: "sun_thu" },
  aljazair: { tz: "Africa/Algiers", workweek: "sun_thu" },
  libya: { tz: "Africa/Tripoli", workweek: "sun_thu" },
  yemen: { tz: "Asia/Aden", workweek: "sun_thu" },
  "united arab emirates": { tz: "Asia/Dubai", workweek: "mon_fri" },
  uae: { tz: "Asia/Dubai", workweek: "mon_fri" },
  uea: { tz: "Asia/Dubai", workweek: "mon_fri" },
  dubai: { tz: "Asia/Dubai", workweek: "mon_fri" },
  "abu dhabi": { tz: "Asia/Dubai", workweek: "mon_fri" },
  lebanon: { tz: "Asia/Beirut", workweek: "mon_fri" },
  morocco: { tz: "Africa/Casablanca", workweek: "mon_fri" },
  maroko: { tz: "Africa/Casablanca", workweek: "mon_fri" },
  tunisia: { tz: "Africa/Tunis", workweek: "mon_fri" },
  turkey: { tz: "Europe/Istanbul", workweek: "mon_fri" },
  turkiye: { tz: "Europe/Istanbul", workweek: "mon_fri" },
  turki: { tz: "Europe/Istanbul", workweek: "mon_fri" },

  // Afrika Sub-Sahara
  nigeria: { tz: "Africa/Lagos" },
  kenya: { tz: "Africa/Nairobi" },
  "south africa": { tz: "Africa/Johannesburg" },
  "afrika selatan": { tz: "Africa/Johannesburg" },
  ghana: { tz: "Africa/Accra" },
  ethiopia: { tz: "Africa/Addis_Ababa" },
  tanzania: { tz: "Africa/Dar_es_Salaam" },
  senegal: { tz: "Africa/Dakar" },

  // Eropa
  "united kingdom": { tz: "Europe/London" },
  uk: { tz: "Europe/London" },
  england: { tz: "Europe/London" },
  inggris: { tz: "Europe/London" },
  ireland: { tz: "Europe/Dublin" },
  irlandia: { tz: "Europe/Dublin" },
  portugal: { tz: "Europe/Lisbon" },
  netherlands: { tz: "Europe/Amsterdam" },
  "the netherlands": { tz: "Europe/Amsterdam" },
  holland: { tz: "Europe/Amsterdam" },
  belanda: { tz: "Europe/Amsterdam" },
  belgium: { tz: "Europe/Brussels" },
  belgia: { tz: "Europe/Brussels" },
  france: { tz: "Europe/Paris" },
  prancis: { tz: "Europe/Paris" },
  germany: { tz: "Europe/Berlin" },
  jerman: { tz: "Europe/Berlin" },
  austria: { tz: "Europe/Vienna" },
  switzerland: { tz: "Europe/Zurich" },
  swiss: { tz: "Europe/Zurich" },
  italy: { tz: "Europe/Rome" },
  italia: { tz: "Europe/Rome" },
  spain: { tz: "Europe/Madrid" },
  spanyol: { tz: "Europe/Madrid" },
  poland: { tz: "Europe/Warsaw" },
  polandia: { tz: "Europe/Warsaw" },
  "czech republic": { tz: "Europe/Prague" },
  czechia: { tz: "Europe/Prague" },
  ceko: { tz: "Europe/Prague" },
  denmark: { tz: "Europe/Copenhagen" },
  sweden: { tz: "Europe/Stockholm" },
  swedia: { tz: "Europe/Stockholm" },
  norway: { tz: "Europe/Oslo" },
  norwegia: { tz: "Europe/Oslo" },
  finland: { tz: "Europe/Helsinki" },
  finlandia: { tz: "Europe/Helsinki" },
  greece: { tz: "Europe/Athens" },
  yunani: { tz: "Europe/Athens" },
  romania: { tz: "Europe/Bucharest" },
  hungary: { tz: "Europe/Budapest" },
  hungaria: { tz: "Europe/Budapest" },
  bulgaria: { tz: "Europe/Sofia" },
  croatia: { tz: "Europe/Zagreb" },
  slovakia: { tz: "Europe/Bratislava" },
  slovenia: { tz: "Europe/Ljubljana" },
  lithuania: { tz: "Europe/Vilnius" },
  latvia: { tz: "Europe/Riga" },
  estonia: { tz: "Europe/Tallinn" },
  ukraine: { tz: "Europe/Kyiv" },
  ukraina: { tz: "Europe/Kyiv" },
  russia: { tz: "Europe/Moscow" },
  rusia: { tz: "Europe/Moscow" },
  georgia: { tz: "Asia/Tbilisi" },
  azerbaijan: { tz: "Asia/Baku" },
  armenia: { tz: "Asia/Yerevan" },
  kazakhstan: { tz: "Asia/Almaty" },

  // Amerika Utara & Selatan
  "united states": { tz: "America/New_York" },
  "united states of america": { tz: "America/New_York" },
  usa: { tz: "America/New_York" },
  us: { tz: "America/New_York" },
  amerika: { tz: "America/New_York" },
  "amerika serikat": { tz: "America/New_York" },
  florida: { tz: "America/New_York" },
  "new york": { tz: "America/New_York" },
  california: { tz: "America/Los_Angeles" },
  texas: { tz: "America/Chicago" },
  canada: { tz: "America/Toronto" },
  kanada: { tz: "America/Toronto" },
  mexico: { tz: "America/Mexico_City" },
  meksiko: { tz: "America/Mexico_City" },
  brazil: { tz: "America/Sao_Paulo" },
  brasil: { tz: "America/Sao_Paulo" },
  argentina: { tz: "America/Argentina/Buenos_Aires" },
  chile: { tz: "America/Santiago" },
  colombia: { tz: "America/Bogota" },
  kolombia: { tz: "America/Bogota" },
  peru: { tz: "America/Lima" },
  ecuador: { tz: "America/Guayaquil" },
  panama: { tz: "America/Panama" },

  // Asia & Oseania
  indonesia: { tz: "Asia/Jakarta" },
  singapore: { tz: "Asia/Singapore" },
  singapura: { tz: "Asia/Singapore" },
  malaysia: { tz: "Asia/Kuala_Lumpur" },
  thailand: { tz: "Asia/Bangkok" },
  vietnam: { tz: "Asia/Ho_Chi_Minh" },
  philippines: { tz: "Asia/Manila" },
  filipina: { tz: "Asia/Manila" },
  brunei: { tz: "Asia/Brunei" },
  cambodia: { tz: "Asia/Phnom_Penh" },
  myanmar: { tz: "Asia/Yangon" },
  china: { tz: "Asia/Shanghai" },
  tiongkok: { tz: "Asia/Shanghai" },
  "hong kong": { tz: "Asia/Hong_Kong" },
  taiwan: { tz: "Asia/Taipei" },
  japan: { tz: "Asia/Tokyo" },
  jepang: { tz: "Asia/Tokyo" },
  "south korea": { tz: "Asia/Seoul" },
  korea: { tz: "Asia/Seoul" },
  "korea selatan": { tz: "Asia/Seoul" },
  india: { tz: "Asia/Kolkata" },
  pakistan: { tz: "Asia/Karachi" },
  bangladesh: { tz: "Asia/Dhaka", workweek: "sun_thu" },
  "sri lanka": { tz: "Asia/Colombo" },
  australia: { tz: "Australia/Sydney" },
  "new zealand": { tz: "Pacific/Auckland" },
  "selandia baru": { tz: "Pacific/Auckland" },
};

// Override zona waktu kota untuk negara besar dengan banyak zona waktu (USA, Canada, Australia)
const CITY_TIMEZONE_OVERRIDES: Record<string, string> = {
  // US Pacific
  "los angeles": "America/Los_Angeles",
  "san francisco": "America/Los_Angeles",
  seattle: "America/Los_Angeles",
  portland: "America/Los_Angeles",
  "san diego": "America/Los_Angeles",
  petaluma: "America/Los_Angeles",
  california: "America/Los_Angeles",
  oregon: "America/Los_Angeles",
  washington: "America/Los_Angeles",
  "las vegas": "America/Los_Angeles",
  // US Mountain
  denver: "America/Denver",
  phoenix: "America/Phoenix",
  "salt lake city": "America/Denver",
  // US Central
  chicago: "America/Chicago",
  houston: "America/Chicago",
  dallas: "America/Chicago",
  austin: "America/Chicago",
  minneapolis: "America/Chicago",
  "kansas city": "America/Chicago",
  // US Eastern
  "new york": "America/New_York",
  miami: "America/New_York",
  boston: "America/New_York",
  atlanta: "America/New_York",
  orlando: "America/New_York",
  philadelphia: "America/New_York",
  // Canada
  vancouver: "America/Vancouver",
  burnaby: "America/Vancouver",
  surrey: "America/Vancouver",
  victoria: "America/Vancouver",
  calgary: "America/Edmonton",
  edmonton: "America/Edmonton",
  winnipeg: "America/Winnipeg",
  toronto: "America/Toronto",
  montreal: "America/Toronto",
  ottawa: "America/Toronto",
  // Australia
  perth: "Australia/Perth",
  adelaide: "Australia/Adelaide",
  brisbane: "Australia/Brisbane",
  melbourne: "Australia/Melbourne",
  sydney: "Australia/Sydney",
};

const WIB_TZ = "Asia/Jakarta";
const WORK_START_HOUR = 9; // 09:00 waktu lokal
const WORK_END_HOUR = 17; // 17:00 waktu lokal
const PRIME_END_MIN = 11 * 60 + 30; // 11:30 waktu lokal

const DAY_NAMES_ID: Record<number, string> = {
  0: "Minggu",
  1: "Senin",
  2: "Selasa",
  3: "Rabu",
  4: "Kamis",
  5: "Jumat",
  6: "Sabtu",
};

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function resolveTimezoneConfig(
  country?: string | null,
  city?: string | null
): CountryTzConfig | null {
  const cNorm = (country || "").trim().toLowerCase();
  const cityNorm = (city || "").trim().toLowerCase();

  let base: CountryTzConfig | null = cNorm ? COUNTRY_TIMEZONES[cNorm] || null : null;

  // Pencocokan parsial jika nama negara ada tambahan (misal "United States (USA)")
  if (!base && cNorm) {
    for (const [key, cfg] of Object.entries(COUNTRY_TIMEZONES)) {
      if (key.length >= 4 && (cNorm.includes(key) || key.includes(cNorm))) {
        base = cfg;
        break;
      }
    }
  }

  // Cek apakah kota cocok dengan override zona waktu
  if (cityNorm) {
    for (const [cityKey, cityTz] of Object.entries(CITY_TIMEZONE_OVERRIDES)) {
      if (cityNorm.includes(cityKey)) {
        return {
          tz: cityTz,
          workweek: base?.workweek || "mon_fri",
        };
      }
    }
  }

  return base;
}

function getZonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value || "";

  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  const weekday = WEEKDAY_MAP[get("weekday")] ?? 1;

  return { year, month, day, hour, minute, weekday };
}

/**
 * Menghitung selisih menit (targetTZ - WIB) pada momen `date` (otomatis akurat saat DST).
 * Contoh: Mesir (UTC+2) vs WIB (UTC+7) => -300 menit (-5 jam).
 */
function getOffsetMinutesFromWib(date: Date, targetTimeZone: string): number {
  const target = getZonedParts(date, targetTimeZone);
  const wib = getZonedParts(date, WIB_TZ);

  const targetAsUtcMs = Date.UTC(
    target.year,
    target.month - 1,
    target.day,
    target.hour,
    target.minute
  );
  const wibAsUtcMs = Date.UTC(
    wib.year,
    wib.month - 1,
    wib.day,
    wib.hour,
    wib.minute
  );

  return Math.round((targetAsUtcMs - wibAsUtcMs) / 60_000);
}

function formatMinutesAsHHMM(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hh = Math.floor(normalized / 60);
  const mm = normalized % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function formatOffsetLabel(offsetMinutes: number): string {
  if (offsetMinutes === 0) return "Sama dengan WIB";
  const sign = offsetMinutes > 0 ? "+" : "-";
  const absMins = Math.abs(offsetMinutes);
  const hours = Math.floor(absMins / 60);
  const mins = absMins % 60;
  if (mins === 0) {
    return `${sign}${hours} jam dari WIB`;
  }
  return `${sign}${hours} jam ${mins} mnt dari WIB`;
}

/**
 * Menghitung status jam kerja korporat & rekomendasi waktu kirim email dalam WIB
 * berdasarkan negara & kota perusahaan (100% deterministik, 0 token, akurat DST).
 */
export function getBuyerOutreachTiming(
  country?: string | null,
  city?: string | null,
  now: Date = new Date()
): OutreachTimingInfo | null {
  const config = resolveTimezoneConfig(country, city);
  if (!config) return null;

  try {
    const local = getZonedParts(now, config.tz);
    const offsetMins = getOffsetMinutesFromWib(now, config.tz);

    // Konversi jam kerja lokal (09:00 - 17:00) ke jam WIB:
    // WIB = lokal - offsetMins (karena offsetMins = lokal - WIB)
    const wibStartMins = WORK_START_HOUR * 60 - offsetMins;
    const wibEndMins = WORK_END_HOUR * 60 - offsetMins;
    const wibPrimeEndMins = PRIME_END_MIN - offsetMins;

    const wibWorkWindow = `${formatMinutesAsHHMM(wibStartMins)}–${formatMinutesAsHHMM(
      wibEndMins
    )} WIB`;
    const wibPrimeWindow = `${formatMinutesAsHHMM(
      wibStartMins
    )}–${formatMinutesAsHHMM(wibPrimeEndMins)} WIB`;

    const workweek = config.workweek || "mon_fri";
    const isWeekend =
      workweek === "sun_thu"
        ? local.weekday === 5 || local.weekday === 6 // Jumat & Sabtu
        : local.weekday === 0 || local.weekday === 6; // Minggu & Sabtu

    const localMinutesNow = local.hour * 60 + local.minute;
    const workStartMins = WORK_START_HOUR * 60;
    const workEndMins = WORK_END_HOUR * 60;

    let status: OutreachTimeStatus;
    let statusLabel: string;
    let dotClass: string;
    let textClass: string;
    let badgeClass: string;

    if (isWeekend) {
      status = "WEEKEND";
      statusLabel = "Akhir Pekan";
      dotClass = "bg-white/35";
      textClass = "text-white/45";
      badgeClass = "bg-white/[0.04] text-white/55 border-white/10";
    } else if (
      localMinutesNow >= workStartMins &&
      localMinutesNow < workEndMins
    ) {
      status = "ACTIVE";
      statusLabel = "Jam Kerja Aktif";
      dotClass = "bg-emerald-400";
      textClass = "text-emerald-300";
      badgeClass = "bg-emerald-500/12 text-emerald-300 border-emerald-400/25";
    } else if (
      localMinutesNow >= workStartMins - 120 &&
      localMinutesNow < workStartMins
    ) {
      status = "UPCOMING";
      statusLabel = "Menjelang Jam Kerja";
      dotClass = "bg-amber-400";
      textClass = "text-amber-200";
      badgeClass = "bg-amber-500/12 text-amber-200 border-amber-400/25";
    } else {
      status = "OUTSIDE";
      statusLabel = "Di Luar Jam Kerja";
      dotClass = "bg-white/35";
      textClass = "text-white/45";
      badgeClass = "bg-white/[0.04] text-white/55 border-white/10";
    }

    return {
      timeZone: config.tz,
      status,
      statusLabel,
      dotClass,
      textClass,
      badgeClass,
      localTimeStr: `${String(local.hour).padStart(2, "0")}:${String(
        local.minute
      ).padStart(2, "0")}`,
      localDayName: DAY_NAMES_ID[local.weekday] || "",
      wibWorkWindow,
      wibPrimeWindow,
      workdaysLabel: workweek === "sun_thu" ? "Minggu–Kamis" : "Senin–Jumat",
      offsetFromWibLabel: formatOffsetLabel(offsetMins),
    };
  } catch {
    return null;
  }
}
