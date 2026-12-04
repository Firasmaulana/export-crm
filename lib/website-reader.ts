export interface WebsiteReadResult {
  readable: boolean;
  url: string;
  title: string;
  description: string;
  textSnippet: string;
  foundEmails: string[];
  foundPhones: string[];
  errorReason?: string;
}

const GENERIC_DOMAINS = new Set([
  "gmail.com",
  "yahoo.com",
  "yahoo.co.id",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "icloud.com",
  "aol.com",
  "protonmail.com",
  "yandex.com",
  "mail.com",
  "zoho.com",
  "linkedin.com",
  "facebook.com",
  "instagram.com",
  "twitter.com",
  "x.com",
]);

const MAX_HTML_BYTES = 260_000;
const FETCH_TIMEOUT_MS = 7_500;

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h) return true;
  if (
    h === "localhost" ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h === "[::1]" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.endsWith(".localhost")
  ) {
    return true;
  }

  // IPv4 literal check
  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 private/link-local literal check
  if (h.startsWith("[")) {
    const inner = h.slice(1, -1);
    if (
      inner === "::1" ||
      inner.startsWith("fc") ||
      inner.startsWith("fd") ||
      inner.startsWith("fe80")
    ) {
      return true;
    }
  }

  return false;
}

export function resolveBuyerWebsiteUrl(
  website?: string | null,
  companyDomain?: string | null
): string | null {
  const raw = (website || "").trim();
  let candidate = raw;

  if (!candidate && companyDomain) {
    const dom = companyDomain.trim().toLowerCase();
    if (dom && !GENERIC_DOMAINS.has(dom) && dom.includes(".")) {
      candidate = `https://${dom}`;
    }
  }

  if (!candidate) return null;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (isPrivateOrBlockedHost(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 31 && code < 127
        ? String.fromCharCode(code)
        : " ";
    });
}

function extractMetaContent(html: string, attrName: string, attrValue: string): string {
  const regex1 = new RegExp(
    `<meta[^>]*${attrName}=["']${attrValue}["'][^>]*content=["']([^"']+)["'][^>]*>`,
    "i"
  );
  const regex2 = new RegExp(
    `<meta[^>]*content=["']([^"']+)["'][^>]*${attrName}=["']${attrValue}["'][^>]*>`,
    "i"
  );
  const match = html.match(regex1) || html.match(regex2);
  return match ? decodeHtmlEntities(match[1]).replace(/\s+/g, " ").trim() : "";
}

function extractTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? decodeHtmlEntities(match[1]).replace(/\s+/g, " ").trim() : "";
}

function extractEmailsAndPhones(html: string, visibleText: string): {
  emails: string[];
  phones: string[];
} {
  const emailSet = new Set<string>();
  const mailtoMatches = html.matchAll(/mailto:([A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})/gi);
  for (const m of mailtoMatches) {
    const email = m[1].toLowerCase().trim();
    if (!/\.(png|jpg|jpeg|webp|svg|gif|css|js)$/i.test(email)) {
      emailSet.add(email);
    }
  }

  const textEmailMatches = visibleText.matchAll(
    /\b([A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})\b/g
  );
  for (const m of textEmailMatches) {
    const email = m[1].toLowerCase().trim();
    if (
      !/\.(png|jpg|jpeg|webp|svg|gif|css|js)$/i.test(email) &&
      !email.includes("example.com") &&
      !email.includes("sentry.io") &&
      !email.includes("wixpress.com")
    ) {
      emailSet.add(email);
    }
  }

  const phoneSet = new Set<string>();
  const waMatches = html.matchAll(
    /(?:wa\.me\/|api\.whatsapp\.com\/send\?[^"']*phone=)(\+?\d{7,16})/gi
  );
  for (const m of waMatches) {
    phoneSet.add(`+${m[1].replace(/^\+/, "")}`);
  }

  const telMatches = html.matchAll(/tel:(\+?[\d\s\-()]{7,22})/gi);
  for (const m of telMatches) {
    const cleaned = m[1].replace(/[^\d+]/g, "");
    if (cleaned.replace(/\D/g, "").length >= 8) {
      phoneSet.add(cleaned);
    }
  }

  return {
    emails: Array.from(emailSet).slice(0, 5),
    phones: Array.from(phoneSet).slice(0, 5),
  };
}

function htmlToCleanText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
      .replace(/<iframe[\s\S]*?<\/iframe>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function detectBlockedOrEmptyPage(title: string, text: string): string | null {
  const combined = `${title} ${text.slice(0, 400)}`.toLowerCase();
  if (
    combined.includes("just a moment...") ||
    combined.includes("attention required! | cloudflare") ||
    combined.includes("checking your browser before accessing") ||
    combined.includes("enable javascript and cookies to continue") ||
    combined.includes("ddos protection by cloudflare")
  ) {
    return "Website diproteksi Cloudflare / anti-bot";
  }

  if (
    /^(403 forbidden|access denied|404 not found|domain for sale|parked domain)/i.test(
      title.trim()
    )
  ) {
    return `Halaman error / tidak aktif (${title.trim()})`;
  }

  if (text.length < 60 && title.length < 15) {
    return "Isi website terlalu sedikit / render JavaScript kosong";
  }

  return null;
}

function findAboutPageUrl(html: string, baseUrl: string): string | null {
  const linkMatches = html.matchAll(/<a[^>]*href=["']([^"'#]+)["'][^>]*>/gi);
  try {
    const base = new URL(baseUrl);
    for (const m of linkMatches) {
      const href = m[1].trim();
      if (!/(about|company|who-we-are|profile|products|catalog)/i.test(href)) {
        continue;
      }
      const resolved = new URL(href, base);
      if (
        resolved.origin === base.origin &&
        resolved.pathname !== base.pathname &&
        !isPrivateOrBlockedHost(resolved.hostname)
      ) {
        return resolved.toString();
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function fetchHtmlLimited(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<{ ok: boolean; html: string; finalUrl: string; errorReason?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9,id;q=0.7",
      },
    });

    // Validasi ulang final URL setelah redirect (cegah SSRF redirect)
    try {
      const finalParsed = new URL(res.url || url);
      if (
        (finalParsed.protocol !== "http:" && finalParsed.protocol !== "https:") ||
        isPrivateOrBlockedHost(finalParsed.hostname)
      ) {
        return {
          ok: false,
          html: "",
          finalUrl: url,
          errorReason: "Redirect menuju alamat jaringan privat diblokir",
        };
      }
    } catch {
      // ignore
    }

    if (!res.ok) {
      return {
        ok: false,
        html: "",
        finalUrl: res.url || url,
        errorReason: `HTTP ${res.status} saat membuka website`,
      };
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (
      contentType &&
      !contentType.includes("text/html") &&
      !contentType.includes("text/plain") &&
      !contentType.includes("application/xhtml")
    ) {
      return {
        ok: false,
        html: "",
        finalUrl: res.url || url,
        errorReason: `Format konten bukan halaman web (${contentType.split(";")[0]})`,
      };
    }

    // Baca body secara bertahap dengan batas maksimal MAX_HTML_BYTES
    const reader = res.body?.getReader();
    if (!reader) {
      const text = (await res.text()).slice(0, MAX_HTML_BYTES);
      return { ok: true, html: text, finalUrl: res.url || url };
    }

    const decoder = new TextDecoder("utf-8", { fatal: false });
    let html = "";
    let totalBytes = 0;

    while (totalBytes < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        html += decoder.decode(value, { stream: true });
      }
    }
    reader.cancel().catch(() => {});
    html += decoder.decode();

    return { ok: true, html, finalUrl: res.url || url };
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === "AbortError" || err.message.toLowerCase().includes("abort"));
    return {
      ok: false,
      html: "",
      finalUrl: url,
      errorReason: isAbort
        ? "Website timeout (terlalu lama merespons)"
        : "Website gagal diakses / domain tidak aktif",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function readBuyerWebsite(
  website?: string | null,
  companyDomain?: string | null
): Promise<WebsiteReadResult> {
  const resolvedUrl = resolveBuyerWebsiteUrl(website, companyDomain);
  if (!resolvedUrl) {
    return {
      readable: false,
      url: "",
      title: "",
      description: "",
      textSnippet: "",
      foundEmails: [],
      foundPhones: [],
      errorReason: "Link website tidak tersedia / tidak valid",
    };
  }

  let primary = await fetchHtmlLimited(resolvedUrl, FETCH_TIMEOUT_MS);

  // Fallback 1: coba pakai subdomain www. jika domain utama gagal diakses
  if (!primary.ok) {
    try {
      const u = new URL(resolvedUrl);
      if (!u.hostname.startsWith("www.")) {
        u.hostname = `www.${u.hostname}`;
        const retryWww = await fetchHtmlLimited(u.toString(), 5_500);
        if (retryWww.ok) {
          primary = retryWww;
        }
      }
    } catch {
      // ignore
    }
  }

  // Fallback 2: coba http jika https gagal koneksi (beberapa situs ekspor lama belum pakai SSL)
  if (!primary.ok && resolvedUrl.startsWith("https://")) {
    const httpUrl = resolvedUrl.replace(/^https:\/\//i, "http://");
    const retryHttp = await fetchHtmlLimited(httpUrl, 5_000);
    if (retryHttp.ok) {
      primary = retryHttp;
    }
  }

  if (!primary.ok) {
    return {
      readable: false,
      url: resolvedUrl,
      title: "",
      description: "",
      textSnippet: "",
      foundEmails: [],
      foundPhones: [],
      errorReason: primary.errorReason || "Website tidak dapat diakses",
    };
  }

  const title = extractTitle(primary.html);
  const description =
    extractMetaContent(primary.html, "name", "description") ||
    extractMetaContent(primary.html, "property", "og:description");
  let cleanText = htmlToCleanText(primary.html);
  const contacts = extractEmailsAndPhones(primary.html, cleanText);

  const blockedReason = detectBlockedOrEmptyPage(title, cleanText);
  if (blockedReason) {
    return {
      readable: false,
      url: primary.finalUrl,
      title,
      description,
      textSnippet: "",
      foundEmails: contacts.emails,
      foundPhones: contacts.phones,
      errorReason: blockedReason,
    };
  }

  // Jika teks beranda tipis, coba baca 1 halaman About/Products untuk konteks tambahan
  if (cleanText.length < 450) {
    const aboutUrl = findAboutPageUrl(primary.html, primary.finalUrl);
    if (aboutUrl) {
      const aboutRes = await fetchHtmlLimited(aboutUrl, 4_500);
      if (aboutRes.ok) {
        const aboutText = htmlToCleanText(aboutRes.html);
        if (aboutText.length > 80) {
          cleanText = `${cleanText} | ABOUT: ${aboutText.slice(0, 1200)}`;
          const extraContacts = extractEmailsAndPhones(aboutRes.html, aboutText);
          contacts.emails = Array.from(
            new Set([...contacts.emails, ...extraContacts.emails])
          ).slice(0, 5);
          contacts.phones = Array.from(
            new Set([...contacts.phones, ...extraContacts.phones])
          ).slice(0, 5);
        }
      }
    }
  }

  return {
    readable: true,
    url: primary.finalUrl,
    title: title.slice(0, 200),
    description: description.slice(0, 350),
    textSnippet: cleanText.slice(0, 2200),
    foundEmails: contacts.emails,
    foundPhones: contacts.phones,
  };
}
