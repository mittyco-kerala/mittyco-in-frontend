import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, pageHtml } from "./seo-page.js";
import { PAGE_SEO } from "../src/utils/seo.js";

const indexHtml = `<!doctype html><html><head><!-- SEO_HEAD_START --><title>Old title</title><!-- SEO_HEAD_END --><script src="/assets/app.js"></script></head><body><div id="root"></div></body></html>`;

describe("SEO page responses", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("keeps the app script and replaces page metadata without HTML injection", () => {
        const html = pageHtml(indexHtml, {
            ...PAGE_SEO.shop,
            title: 'Kerala Pickles <script>alert(1)</script>',
            description: 'Pickles & spices "from Kerala"',
        });
        expect(html).toContain('src="/assets/app.js"');
        expect(html).toContain("Kerala Pickles &lt;script&gt;alert(1)&lt;/script&gt;");
        expect(html).toContain('content="Pickles &amp; spices &quot;from Kerala&quot;"');
        expect(html).toContain('href="https://www.mittycofoods.com/shop"');
        expect(html).not.toContain("Old title");
    });

    it("serves product-specific metadata and a stable product canonical URL", async () => {
        vi.stubGlobal("fetch", vi.fn(async (url) => {
            if (String(url).endsWith("/index.html")) return new Response(indexHtml);
            if (String(url).includes("product/25/")) return Response.json({
                id: 25,
                name: "Turmeric Powder (മഞ്ഞൾപ്പൊടി)",
                description: "Turmeric powder from Kerala for everyday cooking.",
                variants: [{ id: 10, images: [{ image: "/media/turmeric.jpg", is_primary: true }] }],
            });
            throw new Error(`Unexpected URL: ${url}`);
        }));

        const response = await GET(new Request("https://www.mittycofoods.com/api/seo-page?route=product&id=25&variant=10&size=2"));
        const html = await response.text();
        expect(response.status).toBe(200);
        expect(html).toContain("Turmeric Powder");
        expect(html).toContain('href="https://www.mittycofoods.com/single/25/turmeric-powder"');
        expect(html).toContain('content="product"');
        expect(html).toContain("https://api.13.205.48.46.nip.io/media/turmeric.jpg");
        expect(html).not.toContain("variant=10");
    });

    it("marks filtered search pages noindex", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response(indexHtml)));
        const response = await GET(new Request("https://www.mittycofoods.com/api/seo-page?route=shop&search=turmeric"));
        expect(response.headers.get("X-Robots-Tag")).toBe("noindex, follow");
        expect(await response.text()).toContain('content="noindex, follow"');
    });

    it("serves a refreshed subcategory URL with its category metadata", async () => {
        vi.stubGlobal("fetch", vi.fn(async (url) => {
            if (String(url).endsWith("/index.html")) return new Response(indexHtml);
            if (String(url).endsWith("/home/categories/")) {
                return Response.json([{ id: 1, name: "Coconut Oil", subcategories: [{ id: 8, name: "Hot Processed Coconut Oil" }] }]);
            }
            throw new Error(`Unexpected URL: ${url}`);
        }));

        const response = await GET(new Request("https://www.mittycofoods.com/api/seo-page?route=shop&category=1&subcategory=8"));
        const html = await response.text();

        expect(response.status).toBe(200);
        expect(response.headers.get("X-Robots-Tag")).toBe("noindex, follow");
        expect(html).toContain('href="https://www.mittycofoods.com/shop?category=1"');
        expect(html).toContain("Kerala Coconut Oil");
        expect(html).toContain('src="/assets/app.js"');
    });

    it("keeps the shop page available when category metadata cannot be fetched", async () => {
        vi.stubGlobal("fetch", vi.fn(async (url) => {
            if (String(url).endsWith("/index.html")) return new Response(indexHtml);
            throw new Error("Catalog unavailable");
        }));

        const response = await GET(new Request("https://www.mittycofoods.com/api/seo-page?route=shop&category=1&subcategory=8"));

        expect(response.status).toBe(200);
        expect(await response.text()).toContain('href="https://www.mittycofoods.com/shop"');
    });
});
