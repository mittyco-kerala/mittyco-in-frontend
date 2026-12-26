import { SITE_URL, PAGE_SEO, categorySeo, productSeo } from "../src/utils/seo.js";

const API_BASE_URL = globalThis.process?.env?.SEO_API_BASE_URL || "https://api.13.205.48.46.nip.io/backend/";

function escapeXml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
    })[character]);
}

async function catalog(path, apiBaseUrl) {
    const response = await fetch(new URL(path, apiBaseUrl), {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Catalog request failed with ${response.status}`);
    return response.json();
}

export function sitemapXml(products, categories) {
    const paths = new Set([PAGE_SEO.home.path, PAGE_SEO.shop.path, PAGE_SEO.about.path, PAGE_SEO.contact.path]);
    for (const category of categories.filter((item) => item.is_active !== false)) paths.add(categorySeo(category).path);
    for (const product of products) {
        const path = productSeo(product)?.path;
        if (path) paths.add(path);
    }
    const urls = [...paths].map((path) => `  <url><loc>${escapeXml(new URL(path, SITE_URL))}</loc></url>`).join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;
}

export async function GET(request, { apiBaseUrl = API_BASE_URL } = {}) {
    if (request.method !== "GET") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET" } });
    try {
        const categories = await catalog("home/categories/", apiBaseUrl);
        const products = [];
        let page = 1;
        while (page <= 50) {
            const payload = await catalog(`products/?page_size=100&page=${page}`, apiBaseUrl);
            const items = Array.isArray(payload) ? payload : payload.results;
            if (!Array.isArray(items)) throw new Error("Invalid product catalog");
            products.push(...items);
            if (!payload.next || items.length === 0) break;
            page += 1;
        }
        if (!Array.isArray(categories)) throw new Error("Invalid category catalog");
        return new Response(sitemapXml(products, categories), {
            status: 200,
            headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
        });
    } catch {
        return new Response("Sitemap temporarily unavailable", { status: 503 });
    }
}
