import { PAGE_SEO, SITE_URL, categorySeo, productSeo } from "../src/utils/seo.js";

const API_BASE_URL = globalThis.process?.env?.SEO_API_BASE_URL || "https://api.13.205.48.46.nip.io/backend/";
const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ENTITIES[character]);
}

function pageHtml(indexHtml, seo, { image = "", product = false, noindex = false, apiBaseUrl = API_BASE_URL } = {}) {
    const canonical = new URL(seo.path, SITE_URL).toString();
    const title = escapeHtml(seo.title);
    const description = escapeHtml(seo.description);
    const url = escapeHtml(canonical);
    const imageUrl = image ? escapeHtml(new URL(image, apiBaseUrl).toString()) : "";
    const head = `<!-- SEO_HEAD_START -->
  <title>${title}</title>
  <meta name="description" content="${description}" />
  <meta name="robots" content="${noindex ? "noindex, follow" : "index, follow"}" />
  <link rel="canonical" href="${url}" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:type" content="${product ? "product" : "website"}" />
  <meta property="og:url" content="${url}" />
  <meta property="og:site_name" content="Mittyco" />
  ${imageUrl ? `<meta property="og:image" content="${imageUrl}" />` : ""}
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${description}" />
  ${imageUrl ? `<meta name="twitter:image" content="${imageUrl}" />` : ""}
  <!-- SEO_HEAD_END -->`;

    const rendered = indexHtml.replace(/<!-- SEO_HEAD_START -->[\s\S]*?<!-- SEO_HEAD_END -->/, head);
    if (rendered === indexHtml) throw new Error("SEO head markers missing from index.html");

    // This text is available in the initial response; React replaces it when the app loads.
    const body = `<main><h1>${title}</h1><p>${description}</p></main>`;
    return rendered.replace('<div id="root"></div>', `<div id="root">${body}</div>`);
}

async function apiJson(path, apiBaseUrl) {
    const response = await fetch(new URL(path, apiBaseUrl), {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
        const error = new Error(`Catalog request failed with ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return response.json();
}

function productImage(product, variantId, apiBaseUrl) {
    const variants = Array.isArray(product?.variants) ? product.variants : [];
    const variant = variants.find((item) => String(item.id) === String(variantId)) || variants[0];
    const images = Array.isArray(variant?.images) ? variant.images : [];
    const image = images.find((item) => item?.is_primary) || images[0];
    const value = image?.image || image?.url || product?.product_image || product?.image || "";
    if (!value) return "";
    if (/^https?:\/\//i.test(value)) return value;
    return String(value).startsWith("/media/") ? new URL(value, apiBaseUrl).toString() : value;
}

export async function GET(request, { indexHtml: suppliedIndexHtml, apiBaseUrl = API_BASE_URL } = {}) {
    if (request.method !== "GET") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET" } });

    const url = new URL(request.url);
    const route = url.searchParams.get("route");
    const host = url.hostname === "www.mittycofoods.com" || url.hostname.endsWith(".vercel.app") ? url.origin : SITE_URL;

    try {
        let indexHtml = suppliedIndexHtml;
        if (indexHtml === undefined) {
            const indexResponse = await fetch(new URL("/index.html", host), { signal: AbortSignal.timeout(6000) });
            if (!indexResponse.ok) throw new Error(`HTML request failed with ${indexResponse.status}`);
            indexHtml = await indexResponse.text();
        }
        let seo;
        let image = "";
        let product = false;
        let noindex = false;

        if (route === "product") {
            const id = url.searchParams.get("id") || "";
            if (!/^\d+$/.test(id)) return new Response("Not Found", { status: 404 });
            const item = await apiJson(`product/${encodeURIComponent(id)}/`, apiBaseUrl);
            seo = productSeo(item);
            if (!seo) return new Response("Not Found", { status: 404 });
            image = productImage(item, url.searchParams.get("variant"), apiBaseUrl);
            product = true;
        } else if (route === "shop") {
            const categoryId = url.searchParams.get("category");
            if (categoryId && /^\d+$/.test(categoryId)) {
                try {
                    const categories = await apiJson("home/categories/", apiBaseUrl);
                    const category = Array.isArray(categories) ? categories.find((item) => String(item.id) === categoryId) : null;
                    seo = categorySeo(category);
                } catch {
                    // A catalog outage must not prevent the shop app from loading.
                    seo = PAGE_SEO.shop;
                }
            } else {
                seo = PAGE_SEO.shop;
            }
            noindex = Boolean(url.searchParams.get("search") || url.searchParams.get("page") || url.searchParams.get("subcategory") || url.searchParams.get("offer"));
        } else if (route === "about" || route === "contact") {
            seo = PAGE_SEO[route];
        } else {
            return new Response("Not Found", { status: 404 });
        }

        return new Response(pageHtml(indexHtml, seo, { image, product, noindex, apiBaseUrl }), {
            status: 200,
            headers: {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
                ...(noindex ? { "X-Robots-Tag": "noindex, follow" } : {}),
            },
        });
    } catch (error) {
        return new Response("SEO page temporarily unavailable", { status: error.status === 404 ? 404 : 503 });
    }
}

export { pageHtml };
