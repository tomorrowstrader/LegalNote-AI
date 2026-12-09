import { readFileSync } from "fs";
import path from "path";
import {
  PUBLIC_PAGES,
  applyPageHead,
  isIndexableHost,
  normalisePath,
  resolvePage,
  robotsTxt,
  sitemapXml,
} from "./pageHead";

const template = readFileSync(path.resolve(__dirname, "../../client/index.html"), "utf-8");

describe("resolvePage", () => {
  it("gives each public page its own title, description and canonical", () => {
    const titles = new Set<string>();
    for (const p of PUBLIC_PAGES) {
      const r = resolvePage(p.path);
      expect(r.status).toBe(200);
      expect(r.index).toBe(true);
      expect(r.canonical).toBe(`https://legalnote.ai${p.path}`);
      titles.add(r.title);
    }
    expect(titles.size).toBe(PUBLIC_PAGES.length);
  });

  it("ignores query strings and trailing slashes", () => {
    expect(resolvePage("/security/?utm_source=x").canonical).toBe("https://legalnote.ai/security");
    expect(normalisePath("/features#top")).toBe("/features");
  });

  it("serves private and token pages with 200 but not for indexing", () => {
    for (const p of ["/case/abc", "/share/xyz", "/dpa/confirm/t", "/admin/billing", "/login", "/pricing", "/cases"]) {
      const r = resolvePage(p);
      expect(r.status, p).toBe(200);
      expect(r.index, p).toBe(false);
      expect(r.canonical, p).toBeNull();
    }
  });

  it("returns 404 for addresses the app does not know", () => {
    for (const p of ["/this-page-does-not-exist", "/robots.php", "/case/a/b"]) {
      expect(resolvePage(p).status, p).toBe(404);
    }
  });

  it("puts organisation and price data on the home page only", () => {
    const home = JSON.stringify(resolvePage("/").jsonLd);
    expect(home).toContain("LegalNote Technologies Ltd");
    expect(home).toContain('"price":"149"');
    expect(home).toContain('"priceCurrency":"GBP"');
    expect(resolvePage("/security").jsonLd).toEqual([]);
  });
});

describe("applyPageHead", () => {
  it("replaces the title and description and adds canonical and preview tags", () => {
    const html = applyPageHead(template, resolvePage("/security"), { indexableHost: true });
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).toContain("<title>Security | LegalNote</title>");
    expect(html.match(/name="description"/g)).toHaveLength(1);
    expect(html).toContain('<link rel="canonical" href="https://legalnote.ai/security">');
    expect(html).toContain('<meta name="robots" content="index, follow">');
    expect(html.match(/property="og:image"/g)).toHaveLength(1);
    expect(html.match(/name="twitter:card"/g)).toHaveLength(1);
  });

  it("never allows indexing away from the live domain", () => {
    const html = applyPageHead(template, resolvePage("/"), { indexableHost: false });
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
  });

  it("keeps JSON-LD from breaking out of its script block", () => {
    const page = { ...resolvePage("/"), jsonLd: [{ name: "</script><script>alert(1)</script>" }] };
    const html = applyPageHead(template, page, { indexableHost: true });
    expect(html).not.toContain("</script><script>alert(1)");
  });
});

describe("site copy rules", () => {
  const all = JSON.stringify([PUBLIC_PAGES, resolvePage("/").jsonLd, robotsTxt({ indexableHost: true })]);
  it("never mentions legal advice products, the supplier or a bot", () => {
    expect(all).not.toMatch(/legal opinion|\bbot\b|recall|frankfurt|founding/i);
    // "legal advice" may appear only in the disclaimer that LegalNote does not provide it.
    expect(all.replace(/does not provide legal advice/g, "")).not.toMatch(/legal advice/i);
  });
  it("uses no em dashes or en dashes", () => {
    expect(all).not.toMatch(/[–—]/);
  });
});

describe("robots.txt and sitemap.xml", () => {
  it("blocks everything away from the live domain", () => {
    expect(robotsTxt({ indexableHost: false })).toBe("User-agent: *\nDisallow: /\n");
  });
  it("points crawlers at the sitemap on the live domain", () => {
    const txt = robotsTxt({ indexableHost: true });
    expect(txt).toContain("Sitemap: https://legalnote.ai/sitemap.xml");
    expect(txt).toContain("Disallow: /api/");
    expect(txt).not.toMatch(/Disallow: \/\n/);
  });
  it("lists every public page", () => {
    const xml = sitemapXml();
    expect(xml.match(/<loc>/g)).toHaveLength(PUBLIC_PAGES.filter((p) => p.sitemap).length);
    expect(xml).toContain("<loc>https://legalnote.ai/</loc>");
  });
  it("recognises only the live domain as indexable", () => {
    expect(isIndexableHost("legalnote.ai")).toBe(true);
    expect(isIndexableHost("www.legalnote.ai")).toBe(false);
    expect(isIndexableHost("legalnote-staging.up.railway.app")).toBe(false);
    expect(isIndexableHost(undefined)).toBe(false);
  });
});
