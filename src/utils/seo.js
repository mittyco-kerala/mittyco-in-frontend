export const SITE_URL = "https://www.mittycofoods.com";

export const PAGE_SEO = {
    home: {
        title: "Kerala Coconut Oil, Pickles & Spices | Mittyco",
        description: "Explore Mittyco's cold pressed coconut oil, traditional Kerala pickles and spices, prepared in Kannur, Kerala.",
        path: "/",
    },
    shop: {
        title: "Shop Kerala Coconut Oil, Pickles & Spices | Mittyco",
        description: "Browse Mittyco's coconut oils, Kerala pickles and spice powders. Discover traditional flavours from Kannur, Kerala.",
        path: "/shop",
    },
    about: {
        title: "About Mittyco | Kerala Food Brand from Kannur",
        description: "Meet Mittyco, a Kerala food brand from Kannur making coconut oils, homemade pickles and spices with familiar recipes and careful preparation.",
        path: "/about",
    },
    contact: {
        title: "Contact Mittyco | Kerala Coconut Oil, Pickles & Spices",
        description: "Contact Mittyco about our Kerala coconut oils, pickles, spices and orders.",
        path: "/contact",
    },
};

const CATEGORY_COPY = {
    "coconut oil": {
        title: "Kerala Coconut Oil | Cold Pressed & Virgin Oil | Mittyco",
        description: "Explore Mittyco cold pressed coconut oil and hot processed virgin coconut oil from Kerala.",
    },
    pickles: {
        title: "Kerala Pickles | Mango, Fish & More | Mittyco",
        description: "Discover Mittyco Kerala pickles, including mango, lemon, garlic, fish, prawn and chicken varieties.",
    },
    spices: {
        title: "Kerala Spices & Masala Powders | Mittyco",
        description: "Shop Mittyco Kerala spices and masala powders, including pepper, turmeric, chilli, sambar and coriander.",
    },
};

export function categorySeo(category) {
    if (!category?.id || !category?.name || category?.is_active === false) return PAGE_SEO.shop;
    const name = String(category.name).trim();
    const copy = CATEGORY_COPY[name.toLowerCase()] || {
        title: `${name} | Shop Mittyco Kerala Foods`,
        description: `Explore ${name} from Mittyco, a food brand from Kannur, Kerala.`,
    };
    return { ...copy, path: `/shop?category=${encodeURIComponent(category.id)}` };
}

export function productSeo(product) {
    if (!product?.id || !product?.name || product?.is_active === false) return null;
    const name = String(product.name).replace(/\s+/g, " ").trim();
    const description = String(product.description || "")
        .replace(/<[^>]*>/g, " ")
        .split(/\r?\n+/)
        .map((line) => line.replace(/\s+/g, " ").trim())
        .find((line) => line.length >= 45) || "";
    const fallback = `Explore ${name} from Mittyco, a Kerala food brand from Kannur.`;
    const summary = description || fallback;
    return {
        title: `${name} | Mittyco`,
        description: summary.length > 155 ? `${summary.slice(0, 152).replace(/\s+\S*$/, "")}…` : summary,
        path: `/single/${encodeURIComponent(product.id)}/${slugify(name)}`,
    };
}

export function slugify(value) {
    return String(value || "")
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/&/g, " and ")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "product";
}

export function applySeo(seo, options = {}) {
    if (!seo || typeof document === "undefined") return;
    const canonical = new URL(seo.path, SITE_URL).toString();
    document.title = seo.title;

    const setMeta = (selector, attribute, value) => {
        let element = document.head.querySelector(selector);
        if (!element) {
            element = document.createElement("meta");
            element.setAttribute(attribute, selector.match(/\[(?:name|property)="([^"]+)"\]/)?.[1] || "");
            document.head.appendChild(element);
        }
        element.setAttribute("content", value);
    };
    setMeta('meta[name="description"]', "name", seo.description);
    setMeta('meta[name="robots"]', "name", options.noindex ? "noindex, follow" : "index, follow");
    setMeta('meta[property="og:title"]', "property", seo.title);
    setMeta('meta[property="og:description"]', "property", seo.description);
    setMeta('meta[property="og:url"]', "property", canonical);
    setMeta('meta[property="og:type"]', "property", options.product ? "product" : "website");
    setMeta('meta[name="twitter:title"]', "name", seo.title);
    setMeta('meta[name="twitter:description"]', "name", seo.description);
    if (options.image) {
        setMeta('meta[property="og:image"]', "property", options.image);
        setMeta('meta[name="twitter:image"]', "name", options.image);
    } else {
        document.head.querySelector('meta[property="og:image"]')?.remove();
        document.head.querySelector('meta[name="twitter:image"]')?.remove();
    }

    let link = document.head.querySelector('link[rel="canonical"]');
    if (!link) {
        link = document.createElement("link");
        link.rel = "canonical";
        document.head.appendChild(link);
    }
    link.href = canonical;
}
