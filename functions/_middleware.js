import { GET as seoPage } from "../api/seo-page.js";
import { GET as sitemap } from "../api/sitemap.js";
import { GET as productShare } from "../api/product-share.js";

const backendOrigin = "https://backend.mittycofoods.com";
const backendApiBase = `${backendOrigin}/backend/`;

async function proxyBackend(request) {
    const incoming = new URL(request.url);
    const path = incoming.pathname.startsWith("/backend/media/")
        ? incoming.pathname.slice("/backend".length)
        : incoming.pathname;
    const target = new URL(path + incoming.search, backendOrigin);
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("content-length");
    const upstreamRequest = new Request(target, {
        method: request.method,
        headers,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
        duplex: "half",
    });

    const response = await fetch(upstreamRequest, { redirect: "manual" });
    const location = response.headers.get("location");
    if (!location || response.status < 300 || response.status >= 400) return response;

    const redirect = new URL(location, target);
    if (redirect.origin !== backendOrigin) return response;
    const publicPath = redirect.pathname.startsWith("/media/")
        ? `/backend${redirect.pathname}`
        : redirect.pathname;
    const publicUrl = new URL(publicPath + redirect.search + redirect.hash, incoming.origin);
    const redirectHeaders = new Headers(response.headers);
    redirectHeaders.set("location", publicUrl.toString());
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: redirectHeaders,
    });
}

function seoRoute(pathname) {
    if (pathname === "/shop" || pathname === "/products") return { route: "shop" };
    if (pathname === "/about" || pathname === "/contact") return { route: pathname.slice(1) };
    const product = pathname.match(/^\/single\/(\d+)(?:\/[^/]+)?\/?$/);
    return product ? { route: "product", id: product[1] } : null;
}

async function renderSeo(context, route) {
    if (context.request.method !== "GET") {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET" } });
    }
    const requestUrl = new URL(context.request.url);
    const indexUrl = new URL("/index.html", requestUrl);
    const indexResponse = await context.env.ASSETS.fetch(new Request(indexUrl));
    if (!indexResponse.ok) return new Response("Storefront unavailable", { status: 503 });

    const seoUrl = new URL("/api/seo-page", requestUrl);
    seoUrl.search = requestUrl.search;
    if (route) {
        seoUrl.searchParams.set("route", route.route);
        if (route.id) seoUrl.searchParams.set("id", route.id);
    }
    return seoPage(new Request(seoUrl, { headers: context.request.headers }), {
        indexHtml: await indexResponse.text(),
        apiBaseUrl: backendApiBase,
    });
}

export async function onRequest(context) {
    const { request } = context;
    const pathname = new URL(request.url).pathname;

    if (pathname === "/backend" || pathname.startsWith("/backend/")) {
        return proxyBackend(request);
    }
    if (pathname === "/sitemap.xml" || pathname === "/api/sitemap") {
        return sitemap(request, { apiBaseUrl: backendApiBase });
    }
    if (pathname === "/api/product-share") {
        return productShare(request, { backendOrigin });
    }
    if (pathname === "/api/seo-page") return renderSeo(context, null);

    const route = seoRoute(pathname);
    if (route) return renderSeo(context, route);
    return context.next();
}
