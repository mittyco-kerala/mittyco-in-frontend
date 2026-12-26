import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequest } from "./_middleware.js";

afterEach(() => vi.unstubAllGlobals());

describe("Cloudflare Pages storefront routing", () => {
    it("forwards the API request body and cookies to the backend", async () => {
        const upstream = vi.fn(async (request) => {
            expect(request.url).toBe("https://backend.mittycofoods.com/backend/cart/add/");
            expect(request.method).toBe("POST");
            expect(request.headers.get("cookie")).toBe("session=example");
            expect(await request.json()).toEqual({ product_id: 7 });
            return Response.json({ count: 1 });
        });
        vi.stubGlobal("fetch", upstream);

        const response = await onRequest({
            request: new Request("https://www.mittycofoods.com/backend/cart/add/", {
                method: "POST",
                headers: { "content-type": "application/json", cookie: "session=example" },
                body: JSON.stringify({ product_id: 7 }),
            }),
        });

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ count: 1 });
    });

    it("serves backend images from the backend media path", async () => {
        vi.stubGlobal("fetch", vi.fn(async (request) => {
            expect(request.url).toBe("https://backend.mittycofoods.com/media/items/photo.webp");
            return new Response("image", { headers: { "content-type": "image/webp" } });
        }));

        const response = await onRequest({
            request: new Request("https://www.mittycofoods.com/backend/media/items/photo.webp"),
        });

        expect(response.headers.get("content-type")).toBe("image/webp");
    });

    it("renders shop metadata from the local asset and backend catalog", async () => {
        const indexHtml = '<html><head><!-- SEO_HEAD_START --><title>Old</title><!-- SEO_HEAD_END --></head><body><div id="root"></div></body></html>';
        const assetFetch = vi.fn(async () => new Response(indexHtml));
        vi.stubGlobal("fetch", vi.fn(async (url) => {
            expect(String(url)).toBe("https://backend.mittycofoods.com/backend/home/categories/");
            return Response.json([{ id: 1, name: "Coconut Oil", is_active: true }]);
        }));

        const response = await onRequest({
            request: new Request("https://www.mittycofoods.com/shop?category=1"),
            env: { ASSETS: { fetch: assetFetch } },
        });

        const html = await response.text();
        expect(response.status).toBe(200);
        expect(html).toContain("Kerala Coconut Oil");
        expect(html).toContain('href="https://www.mittycofoods.com/shop?category=1"');
        expect(assetFetch).toHaveBeenCalledTimes(1);
    });
});
