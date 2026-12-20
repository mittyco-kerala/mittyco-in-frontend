import { describe, expect, it } from "vitest";
import { sitemapXml } from "./sitemap.js";

describe("SEO sitemap", () => {
    it("includes category and live product canonicals with escaped query strings", () => {
        const xml = sitemapXml([{ id: 25, name: "Turmeric Powder (മഞ്ഞൾപ്പൊടി)" }], [{ id: 3, name: "Spices" }]);
        expect(xml).toContain("https://www.mittycofoods.com/shop?category=3");
        expect(xml).toContain("https://www.mittycofoods.com/single/25/turmeric-powder");
        expect(xml).toContain("https://www.mittycofoods.com/about");
        expect(xml).not.toContain("undefined");
    });
});
