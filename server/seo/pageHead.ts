/**
 * What search engines and link previews see for each address.
 *
 * The client is a single-page app, so every address is served the same index.html.
 * This module gives each public page its own title, description, canonical address and
 * preview tags, marks private and token pages as not for indexing, returns 404 for
 * addresses the app does not know, and builds robots.txt and sitemap.xml.
 *
 * Copy rules: LegalNote never gives legal advice or analysis; never "bot" or a supplier
 * name; data wording only "stored and processed in UK and EU data centres"; no dashes.
 */

export const SITE_ORIGIN = "https://legalnote.ai";

/** Only the live domain may be indexed; staging, previews and local servers never are. */
export const INDEXABLE_HOSTS = new Set(["legalnote.ai"]);

const DEFAULT_DESCRIPTION =
  "For back-to-back client appointments. LegalNote records with consent, in the room or on Teams, Zoom and Google Meet, and has the attendance note ready to adopt.";

/** Plain factual description for structured data, which AI assistants quote. */
const ABOUT_DESCRIPTION =
  "LegalNote records client meetings with consent, in the room or on Teams, Zoom and Google Meet, and drafts the attendance note in legal register for the fee earner to review and adopt. It does not provide legal advice.";

export interface PublicPage {
  path: string;
  title: string;
  description: string;
  /** Listed in sitemap.xml */
  sitemap: boolean;
}

export const PUBLIC_PAGES: PublicPage[] = [
  {
    path: "/",
    title: "LegalNote | Attendance notes from client meetings for UK solicitors",
    description: DEFAULT_DESCRIPTION,
    sitemap: true,
  },
  {
    path: "/features",
    title: "Features | LegalNote",
    description:
      "In the room or on Teams, Zoom and Google Meet: consent comes first, the attendance note is written in legal register, and advice recorded without its reasoning is flagged.",
    sitemap: true,
  },
  {
    path: "/security",
    title: "Security | LegalNote",
    description:
      "Where client data goes: stored and processed in UK and EU data centres, consent sealed to the file, a tamper-evident audit trail and audio deleted after 7 days.",
    sitemap: true,
  },
  {
    path: "/sub-processors",
    title: "Sub-processors | LegalNote",
    description: "The suppliers LegalNote uses to process data, what each one does and where it processes data.",
    sitemap: true,
  },
  {
    path: "/dpa",
    title: "Data Processing Agreement | LegalNote",
    description: "LegalNote's data processing agreement for law firms, under UK GDPR Article 28.",
    sitemap: true,
  },
  {
    path: "/privacy",
    title: "Privacy Policy | LegalNote",
    description: "How LegalNote collects, uses and protects personal data.",
    sitemap: true,
  },
  {
    path: "/terms",
    title: "Terms of Service | LegalNote",
    description: "The terms that apply when a firm uses LegalNote.",
    sitemap: true,
  },
  {
    path: "/cookies",
    title: "Cookie Policy | LegalNote",
    description: "The cookies and similar technologies LegalNote uses, and the ones it does not.",
    sitemap: true,
  },
  {
    path: "/talk",
    title: "Book a call with the founder | LegalNote",
    description: "See what a defensible attendance note looks like: 20 minutes with founder Jazz Dennis, who has worked in technology at Clifford Chance and Charles Russell Speechlys.",
    sitemap: true,
  },
  {
    path: "/get-started",
    title: "Get started | LegalNote",
    description: "One price for every firm, whatever its size: £149 per fee earner a month. Add colleagues whenever you are ready.",
    sitemap: true,
  },
];

/**
 * Every other address the client app routes. These are served normally with a 200,
 * but marked noindex: they are sign-in, token, account or internal pages.
 * Keep in step with client/src/App.tsx.
 */
const PRIVATE_ROUTE_PATTERNS: RegExp[] = [
  /^\/demo\/[^/]+$/,
  /^\/demo-generator$/,
  /^\/demo-generation$/,
  /^\/share\/[^/]+$/,
  /^\/book\/[^/]+$/,
  /^\/booked$/,
  /^\/call\/[^/]+$/,
  /^\/join\/[^/]+$/,
  /^\/acknowledge\/[^/]+$/,
  /^\/badge\/[^/]+$/,
  /^\/invite\/accept\/[^/]+$/,
  /^\/oauth\/callback$/,
  /^\/calendar-sync-confirmation$/,
  /^\/landing-preview$/,
  /^\/landing-old$/,
  /^\/start$/,
  /^\/pricing$/,
  /^\/welcome$/,
  /^\/dpa\/(complete|preview)$/,
  /^\/dpa\/confirm\/[^/]+$/,
  /^\/legal\/acceptance\/[^/]+$/,
  /^\/evaluation\/setup\/[^/]+$/,
  /^\/login$/,
  /^\/support$/,
  /^\/admin(\/[^/]+)?$/,
  /^\/(access-pending|pending-approval|waitlist)$/,
  /^\/(meeting-notes-popout|meeting-strip|write|capture|new-note)$/,
  /^\/case\/[^/]+$/,
  /^\/(cases|settings|profile|audit-logs|my-actions|clients|time-summary|undertakings|team|firm|subscribe|compliance)$/,
  /^\/app\/security$/,
  /^\/clients\/[^/]+$/,
];

/** Paths kept out of crawlers' way in robots.txt (they are also noindex). */
const ROBOTS_DISALLOW = [
  "/api/",
  "/admin",
  "/share/",
  "/book/",
  "/call/",
  "/join/",
  "/acknowledge/",
  "/invite/",
  "/oauth/",
  "/dpa/confirm/",
  "/legal/acceptance/",
  "/evaluation/",
];

export interface ResolvedPage {
  status: 200 | 404;
  title: string;
  description: string;
  /** Absolute canonical address, only for public pages */
  canonical: string | null;
  index: boolean;
  jsonLd: object[];
}

export function normalisePath(rawUrl: string): string {
  let p = rawUrl.split(/[?#]/)[0] || "/";
  try {
    p = decodeURIComponent(p);
  } catch {
    // keep as is
  }
  if (p.length > 1) p = p.replace(/\/+$/, "");
  return p || "/";
}

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${SITE_ORIGIN}/#organization`,
    name: "LegalNote",
    legalName: "LegalNote Technologies Ltd",
    url: `${SITE_ORIGIN}/`,
    logo: `${SITE_ORIGIN}/legalnote-icon.png`,
    description: ABOUT_DESCRIPTION,
    areaServed: "GB",
  };
}

export function softwareJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": `${SITE_ORIGIN}/#software`,
    name: "LegalNote",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: `${SITE_ORIGIN}/`,
    description: ABOUT_DESCRIPTION,
    audience: { "@type": "BusinessAudience", audienceType: "Solicitors and law firms in the United Kingdom" },
    publisher: { "@id": `${SITE_ORIGIN}/#organization` },
    offers: {
      "@type": "Offer",
      price: "149",
      priceCurrency: "GBP",
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price: "149",
        priceCurrency: "GBP",
        unitText: "per fee earner per month",
        billingDuration: "P1M",
      },
    },
  };
}

export function resolvePage(rawUrl: string): ResolvedPage {
  const path = normalisePath(rawUrl);
  const pub = PUBLIC_PAGES.find((p) => p.path === path);
  if (pub) {
    return {
      status: 200,
      title: pub.title,
      description: pub.description,
      canonical: `${SITE_ORIGIN}${pub.path === "/" ? "/" : pub.path}`,
      index: true,
      jsonLd: pub.path === "/" ? [organizationJsonLd(), softwareJsonLd()] : [],
    };
  }
  const known = PRIVATE_ROUTE_PATTERNS.some((re) => re.test(path));
  return {
    status: known ? 200 : 404,
    title: known ? "LegalNote" : "Page not found | LegalNote",
    description: DEFAULT_DESCRIPTION,
    canonical: null,
    index: false,
    jsonLd: [],
  };
}

function escAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** JSON inside a script block: stop "</script>" or "<!--" breaking out of it. */
function safeJson(o: object): string {
  return JSON.stringify(o).replace(/</g, "\\u003c");
}

/**
 * Rewrites the head of index.html for one page. Replaces the title and description,
 * and adds canonical, robots, Open Graph, Twitter and JSON-LD tags before </head>.
 */
export function applyPageHead(html: string, page: ResolvedPage, opts: { indexableHost: boolean }): string {
  const index = page.index && opts.indexableHost;
  let out = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escAttr(page.title)}</title>`);
  out = out.replace(
    /<meta\s+name="description"[^>]*>/,
    `<meta name="description" content="${escAttr(page.description)}">`,
  );
  // Drop the template's own preview tags; this function writes the full set.
  out = out.replace(/\s*<meta\s+(property="og:[^"]+"|name="twitter:[^"]+")[^>]*>/g, "");

  const tags: string[] = [`<meta name="robots" content="${index ? "index, follow" : "noindex, nofollow"}">`];
  if (page.canonical) tags.push(`<link rel="canonical" href="${escAttr(page.canonical)}">`);
  tags.push(
    `<meta property="og:site_name" content="LegalNote">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:locale" content="en_GB">`,
    `<meta property="og:title" content="${escAttr(page.title)}">`,
    `<meta property="og:description" content="${escAttr(page.description)}">`,
    `<meta property="og:image" content="${SITE_ORIGIN}/legalnote-icon.png">`,
    `<meta name="twitter:card" content="summary">`,
    `<meta name="twitter:title" content="${escAttr(page.title)}">`,
    `<meta name="twitter:description" content="${escAttr(page.description)}">`,
    `<meta name="twitter:image" content="${SITE_ORIGIN}/legalnote-icon.png">`,
  );
  if (page.canonical) tags.push(`<meta property="og:url" content="${escAttr(page.canonical)}">`);
  for (const ld of page.jsonLd) tags.push(`<script type="application/ld+json">${safeJson(ld)}</script>`);

  return out.replace("</head>", `    ${tags.join("\n    ")}\n  </head>`);
}

export function robotsTxt(opts: { indexableHost: boolean }): string {
  if (!opts.indexableHost) return "User-agent: *\nDisallow: /\n";
  return [
    "User-agent: *",
    ...ROBOTS_DISALLOW.map((p) => `Disallow: ${p}`),
    "",
    `Sitemap: ${SITE_ORIGIN}/sitemap.xml`,
    "",
  ].join("\n");
}

export function sitemapXml(): string {
  const urls = PUBLIC_PAGES.filter((p) => p.sitemap)
    .map((p) => `  <url><loc>${SITE_ORIGIN}${p.path === "/" ? "/" : p.path}</loc></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function isIndexableHost(hostname: string | undefined): boolean {
  return !!hostname && INDEXABLE_HOSTS.has(hostname.toLowerCase());
}
