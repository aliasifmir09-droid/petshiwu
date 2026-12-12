/**
 * botRenderer.ts — Dynamic Rendering for Search Engine Bots
 *
 * When a known bot (Googlebot, Bingbot, social crawlers, etc.) requests
 * a product, blog, or care guide page, this middleware intercepts the
 * catch-all SPA handler and serves pre-populated HTML instead of the
 * generic React loading shell.
 *
 * Why this matters:
 *   - React Helmet sets meta tags via JS — bots may see generic defaults
 *   - This gives every product page a unique title, description, and
 *     JSON-LD Product schema before any JS runs
 *   - Google shows rich snippets (price, rating, availability) in results
 *   - CTR improvement is typically 20–40% for pages with rich snippets
 *
 * Google explicitly endorses this pattern ("dynamic rendering"):
 * https://developers.google.com/search/docs/crawling-indexing/javascript/dynamic-rendering
 */

import { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import Product from '../models/Product';
import Blog from '../models/Blog';
import CareGuide from '../models/CareGuide';
import Category from '../models/Category';
import logger from '../utils/logger';
import { canonicalPetSlug, classifyRoute, INDEXABLE_LANDING_PATHS } from '../seo/routeClassifier';
import {
  NEIGHBORHOOD_PAGE_REGISTRY,
  getNeighborhoodRoute,
} from '../seo/neighborhoodRegistry';
import { BLOG_REDIRECTS } from '../seo/blogRedirects';
import { isStaticLearningSlug, STATIC_LEARNING_PAGES } from '../seo/staticLearningPages';
import { FEATURED_LEARNING_SLUGS, LEARNING_AUTHOR } from '../seo/featuredLearning';
import { DEFAULT_OG_IMAGE, injectOgTags, resolveShareImage } from '../seo/ogTags';
import { productSearchDescription, productSearchTitle } from '../seo/productSearchSnippet';
import { merchantMpn } from '../utils/googleMerchantFeed';
import { plannedStock } from '../utils/productStock';
import { buildNycHubLinkHtml, buildNycHubShopHtml, isNycShoppableHub } from '../seo/nycShopHub';
import {
  buildBostonHubLinkHtml,
  buildBostonHubShopHtml,
  isBostonLandingPath,
  isBostonShoppableHub,
} from '../seo/bostonShopHub';
import { buildNextDayZipDirectoryHtml } from '../seo/nextDayZipDirectory';
import {
  BRAND_INDEX_META,
  SHOP_BRANDS,
  getShopBrand,
  isShopBrandSlug,
  shopBrandForPath,
  shopBrandStaticPages,
} from '../seo/shopBrands';
import { brandMatchQuery } from '../utils/catalogText';
import { resolveLegacyRedirect } from './slugRedirect';
import { RETIRED_URL_301 } from '../seo/retiredUrlMap';

// ---------------------------------------------------------------------------
// Bot detection
// ---------------------------------------------------------------------------

const BOT_UA_RE =
  /googlebot|adsbot-google|storebot-google|google-inspectiontool|feedfetcher-google|googleproducer|google-shopping|shopping-crawler|bingbot|duckduckbot|baiduspider|yandexbot|sogou|slurp|ia_archiver|facebookexternalhit|twitterbot|linkedinbot|discordbot|slackbot-linkexpanding|whatsapp|telegrambot|applebot|pinterestbot|rogerbot|embedly|quora\s+link\s+preview|showyoubot|outbrain|developers\.google\.com/i;

const isBot = (ua: string): boolean => BOT_UA_RE.test(ua);

const hasQueryString = (req: Request): boolean =>
  !!(req.originalUrl && req.originalUrl.includes('?')) ||
  !!(req.url && req.url.includes('?')) ||
  (typeof req.query === 'object' && Object.keys(req.query).length > 0);

// ---------------------------------------------------------------------------
// HTML template cache (read once at startup, reuse)
// ---------------------------------------------------------------------------

let _indexHtml: string | null = null;

const getIndexHtml = (distPath: string): string => {
  if (!_indexHtml) {
    try {
      _indexHtml = fs.readFileSync(path.join(distPath, 'index.html'), 'utf-8');
    } catch {
      _indexHtml = '';
    }
  }
  return _indexHtml;
};

// ---------------------------------------------------------------------------
// HTML injection helpers
// ---------------------------------------------------------------------------

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const stripTags = (html: string): string => html.replace(/<[^>]*>/g, '');

/** Keep article HTML crawlable without scripts, handlers, or a second H1. */
export const sanitizeArticleHtml = (html: string): string => {
  if (!html) return '';
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/<h1(\s[^>]*)?>/gi, '<h2$1>')
    .replace(/<\/h1>/gi, '</h2>')
    .trim();
};

const organizationAuthorName = (author: unknown): string => {
  if (typeof author === 'string' && author.trim() && !/^[a-f0-9]{24}$/i.test(author.trim())) {
    return author.trim();
  }
  if (author && typeof author === 'object' && typeof (author as { name?: unknown }).name === 'string') {
    const name = (author as { name: string }).name.trim();
    if (name) return name;
  }
  return 'Petshiwu';
};

const careGuideArticleHtml = (guide: {
  content?: string;
  sections?: Array<{ title?: string; content?: string; order?: number }>;
}): string => {
  const parts: string[] = [guide.content || ''];
  if (Array.isArray(guide.sections)) {
    const sections = [...guide.sections].sort((a, b) => (a.order || 0) - (b.order || 0));
    for (const section of sections) {
      if (section.title) parts.push(`<h2>${esc(section.title)}</h2>`);
      if (section.content) parts.push(section.content);
    }
  }
  return sanitizeArticleHtml(parts.join('\n'));
};

/** Decode HTML entities so DB-stored descriptions don't get double-encoded by esc() */
const decodeEntities = (s: string): string =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)));

// Run twice — DB descriptions are double-encoded (e.g. &amp;amp; needs two passes to become &)
const clean = (s: string): string => decodeEntities(decodeEntities(stripTags(s)));

const truncate = (s: string, n: number): string =>
  s.length > n ? s.substring(0, n).trimEnd() + '…' : s;

const escRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Replace <title> tag in the HTML template
 */
const injectTitle = (html: string, title: string): string =>
  html.replace(/<title[^>]*>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`);

/**
 * Replace meta description content
 */
const injectDescription = (html: string, description: string): string =>
  html.replace(
    /(<meta[\s\S]*?name="description"[\s\S]*?content=")[^"]*("[\s\S]*?>)/,
      `$1${esc(description)}$2`
  );

/**
 * Replace or inject the canonical link tag
 */
const injectCanonical = (html: string, canonicalUrl: string): string => {
  const tag = `<link rel="canonical" href="${esc(canonicalUrl)}" />`;
  // Replace existing canonical if present
  if (/<link\s+rel=["']canonical["'][^>]*>/i.test(html)) {
    return html.replace(/<link\s+rel=["']canonical["'][^>]*>/i, () => tag);
  }
  // Otherwise inject before </head>
  return html.replace('</head>', () => `${tag}\n</head>`);
};

const injectHreflang = (html: string, pageUrl: string): string => {
  const tags =
    `<link rel="alternate" hreflang="en-US" href="${esc(pageUrl)}" />\n` +
    `<link rel="alternate" hreflang="x-default" href="${esc(pageUrl)}" />`;
  let out = html.replace(/<link\s+rel=["']alternate["'][^>]*hreflang[^>]*>\s*/gi, '');
  return out.replace('</head>', () => `${tags}\n</head>`);
};

/**
 * Inject a block of meta/script tags immediately before </head>
 */
const injectBeforeHeadClose = (html: string, tags: string): string =>
  // Use the function form of replace so `$&`, `$'` etc. inside `tags`
  // (e.g. a Scene7 URL carrying the literal `$&` size directive) are NOT
  // treated as replacement patterns -- that spliced a literal `</head>`
  // into published og:image URLs and corrupted the tag stream.
  html.replace('</head>', () => `${tags}\n</head>`);

/**
 * Inject an <h1> tag for crawlers.
 * Replaces the existing <h1> in the static template (if any) so there is
 * never more than one H1 — Google reads the first one it encounters,
 * which was previously the generic homepage tagline for every page.
 */
const injectH1 = (html: string, h1Text: string): string => {
  const tag = `<h1>${esc(h1Text)}</h1>`;
  // Replace the first existing H1 found in the document (avoids duplicate H1s)
  if (/<h1[^>]*>[\s\S]*?<\/h1>/i.test(html)) {
    return html.replace(/<h1[^>]*>[\s\S]*?<\/h1>/i, () => tag);
  }
  // Fallback: inject inside root div if no H1 found
  return html.replace('<div id="root">', () => `<div id="root">\n${tag}`);
};

/**
 * Remove a matched opening element and its balanced closing tag.
 * Needed because `#static-shell` nests many <div>s; a lazy regex truncates early.
 */
const removeBalancedElement = (html: string, openTagRe: RegExp): string => {
  const openMatch = openTagRe.exec(html);
  if (!openMatch || openMatch.index === undefined) return html;
  const start = openMatch.index;
  let pos = start + openMatch[0].length;
  let depth = 1;
  const tagRe = /<\/?div\b[^>]*>/gi;
  tagRe.lastIndex = pos;
  let tag: RegExpExecArray | null;
  while ((tag = tagRe.exec(html))) {
    if (/^<\//.test(tag[0])) depth -= 1;
    else depth += 1;
    if (depth === 0) {
      return `${html.slice(0, start)}${html.slice(tag.index + tag[0].length)}`;
    }
  }
  return html;
};

/** Drop the SPA homepage shell so non-home routes do not reuse homepage body/H1. */
export const stripHomepageShell = (html: string): string => {
  let out = removeBalancedElement(html, /<div\b[^>]*\bid=["']static-shell["'][^>]*>/i);
  // Orphan leftovers from older fixtures / partial templates.
  out = removeBalancedElement(out, /<div\b[^>]*\bclass=["'][^"']*\bps-sr-only\b[^"']*["'][^>]*>/i);
  out = out.replace(/<noscript>\s*<div class="ps-ns-wrap">[\s\S]*?<\/div>\s*<\/noscript>/gi, '');
  return out;
};

const GLOBAL_SITE_SCHEMA_TYPES = new Set([
  'Organization',
  'WebSite',
  'LocalBusiness',
  'OnlineStore',
]);

const schemaTypesOf = (node: { '@type'?: unknown } | null | undefined): string[] => {
  const raw = node?.['@type'];
  if (typeof raw === 'string') return [raw];
  if (Array.isArray(raw)) return raw.filter((t): t is string => typeof t === 'string');
  return [];
};

/**
 * Remove template JSON-LD that describes the whole site (Organization / WebSite /
 * LocalBusiness / OnlineStore). Page builders re-inject the types that belong
 * on that route. Nested author Organizations inside Article scripts are kept
 * because they live inside a page-specific top-level @type.
 */
export const stripGlobalSiteSchema = (html: string): string =>
  html.replace(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>\s*/gi,
    (full, body: string) => {
      try {
        const data = JSON.parse(String(body).trim());
        const nodes: Array<{ '@type'?: unknown }> = Array.isArray(data)
          ? data
          : data && typeof data === 'object' && Array.isArray(data['@graph'])
            ? data['@graph']
            : [data];
        if (!nodes.length) return full;
        const hasPageSpecific = nodes.some((node) =>
          schemaTypesOf(node).some((t) => t && !GLOBAL_SITE_SCHEMA_TYPES.has(t))
        );
        if (hasPageSpecific) return full;
        const hasGlobal = nodes.some((node) =>
          schemaTypesOf(node).some((t) => GLOBAL_SITE_SCHEMA_TYPES.has(t))
        );
        return hasGlobal ? '' : full;
      } catch {
        return full;
      }
    }
  );

/** Shared first step for every non-homepage HTML response. */
export const prepareNonHomeTemplate = (template: string): string =>
  stripGlobalSiteSchema(stripHomepageShell(template));

/**
 * Fill #root with crawlable body, then ensure a page H1 exists.
 * Must run after prepareNonHomeTemplate: shell stripping removes the old
 * noscript H1 that injectH1 used to rewrite, so calling injectH1 before the
 * root replace leaves enriched pages with only an H2 title.
 */
export const replaceRootAndEnsureH1 = (html: string, body: string, h1Text: string): string => {
  let out = html;
  if (out.includes('<div id="root"></div>')) {
    out = out.replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
  } else {
    out = out.replace(/<div id="root">[\s\S]*?<\/div>/i, () => `<div id="root">${body}</div>`);
  }
  if (!out.includes(body)) {
    out = out.replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
  }
  return injectH1(out, h1Text);
};

// ---------------------------------------------------------------------------
// Route pattern matching
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Static page meta — title + description for pages not backed by DB data
// ---------------------------------------------------------------------------

const STATIC_PAGES: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'Petshiwu — 10,000+ Pet Products, Ships Nationwide | Same-Day in NYC',
    description: 'Petshiwu is a nationwide pet delivery company. 10,000+ pet products. Free shipping on orders $49+. $7 delivery under $49. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items.',
  },
  '/products': {
    title: 'Pet food & supplies – Ships nationwide | Petshiwu',
    description: 'Browse 10,000+ foods, treats, and supplies for dogs, cats, birds, fish, reptiles, and small animals. Top brands. Free shipping on orders $49+.',
  },
  '/dog': {
    title: 'Dog food & supplies – Ships nationwide | Petshiwu',
    description: 'Shop dog food, treats, toys, and accessories. Purina, Blue Buffalo, Royal Canin. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Free shipping on orders $49+.',
  },
  '/cat': {
    title: 'Cat food & supplies – Ships nationwide | Petshiwu',
    description: 'Shop cat food, litter, toys, and accessories. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Free shipping on orders $49+.',
  },
  '/bird': {
    title: 'Bird Food, Cages & Accessories | Petshiwu',
    description: 'Shop bird food, cages, perches, and accessories for all bird species. Premium brands. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Free shipping on orders $49+.',
  },
  '/fish': {
    title: 'Fish Food, Aquarium Supplies & Tanks | Petshiwu',
    description: 'Find fish food, filters, aquarium supplies, and tanks for freshwater and saltwater fish. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Free shipping on orders $49+.',
  },
  '/reptile': {
    title: 'Reptile Food, Terrariums & Supplies | Petshiwu',
    description: 'Shop reptile food, terrariums, heating, and accessories for snakes, lizards, and turtles. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Free shipping on orders $49+.',
  },
  '/other-animals': {
    title: 'Other Animal Supplies | Ships nationwide | Petshiwu',
    description: 'Shop supplies for rabbits, guinea pigs, hamsters, reptiles, birds, fish, and other companion animals. Nationwide delivery in 2-5 business days from Petshiwu. Same-day delivery in NYC on locally stocked items.',
  },
  '/small-animal': {
    title: 'Small Animal Food, Cages & Accessories | Petshiwu',
    description: 'Shop food, cages, bedding, and toys for hamsters, rabbits, guinea pigs, and more. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Free shipping on orders $49+.',
  },
  '/about': {
    title: 'About Petshiwu — Pet Delivery Platform and Company',
    description: 'Petshiwu is a pet delivery platform and company. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Warehouse only — not a store. We only deliver.',
  },
  '/our-promise': {
    title: 'Our Promise | Petshiwu',
    description: 'Fair prices and no autoship. Free shipping on orders $49+. 365-day returns. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items.',
  },
  '/for-pet-parents': {
    title: 'For Pet Parents | Petshiwu',
    description: 'Food, treats, and care without a subscription. Shop Hill\'s, Royal Canin, Purina, and more. Free shipping on orders $49+.',
  },
  '/from-queens': {
    title: 'How We Ship | Petshiwu',
    description: 'Petshiwu is a pet delivery platform and company. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Warehouse only — not a store. We only deliver.',
  },
  '/editorial-standards': {
    title: 'How We Write Pet Care Guides | Petshiwu',
    description: 'Petshiwü Care Desk standards: people-first education, veterinarian-first health advice, and we keep indexed guide URLs live.',
  },
  '/contact': {
    title: 'Contact Us | Petshiwu',
    description: 'Contact Petshiwu about orders and delivery. Jackson Heights is office and warehouse only — not a store. We only deliver.',
  },
  '/faq': {
    title: 'Frequently Asked Questions | Petshiwu',
    description: 'Answers to common questions about ordering, shipping, returns, and products at Petshiwu. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items.',
  },
  '/return-policy': {
    title: 'Return & Exchange Policy | Petshiwu',
    description: 'Learn about Petshiwu\'s 365-day return policy for pet food, toys, and supplies. Return unused items within 365 days of delivery.',
  },
  '/returns': {
    title: 'Start a Return | Petshiwu',
    description: 'Start a Petshiwu return with your order number and email. Unused items can be returned within 365 days of delivery.',
  },
  '/privacy': {
    title: 'Privacy Policy | Petshiwu',
    description: 'Read Petshiwu\'s privacy policy to understand how we collect, use, and protect your personal information.',
  },
  '/cookie-policy': {
    title: 'Cookie Policy | Petshiwu',
    description: 'Petshiwu cookie policy: which cookies we use, who provides them, why, how long they last, and how to change your consent.',
  },
  '/terms': {
    title: 'Terms of Service | Petshiwu',
    description: 'Review the terms and conditions for using Petshiwu\'s website and purchasing pet food, toys, and supplies.',
  },
  '/shipping': {
    title: 'Shipping Policy | Petshiwu',
    description: 'Same-day NYC for locally stocked items. Nationwide delivery in 2-5 business days. $7 delivery under $49, free at $49. Does not ship to Alaska or Hawaii.',
  },
  '/delivery-zips': {
    title: 'NYC Same-Day Delivery | Petshiwu',
    description: 'Petshiwü delivers same-day in New York City — all five boroughs. In-stock products are eligible for same-day delivery. Check your ZIP. Shipped items go nationwide in 2-5 business days.',
  },
  // FIX: Plural pet-type entries REMOVED. These (/dogs, /cats, /birds, /reptiles,
  // /small-animals) used to self-canonicalize with duplicate content vs. the real
  // singular routes (/dog, /cat, /bird, /reptile, /small-pet). They are now handled
  // by a 301 redirect middleware in server.ts that sends them to the canonical
  // singular URLs before the botRenderer runs.
  '/fish-tanks': {
    title: 'Aquarium Supplies & Fish Tanks | Petshiwu',
    description: 'Shop aquariums, filters, and accessories for freshwater and saltwater fish. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Free shipping on orders $49+.',
  },
  '/search': {
    title: 'Search Products | Petshiwu',
    description: 'Search 10,000+ pet products for dogs, cats, birds, fish, reptiles, and small animals at Petshiwu. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Free shipping on orders $49+.',
  },
  '/deals': {
    title: "Today's Deals & Pet Supply Discounts | Petshiwu",
    description: 'Save on premium pet food, treats, toys, and supplies. Daily deals and discounts on top brands for dogs, cats, birds, fish, and more. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items.',
  },
  '/donate': {
    title: 'Donate to Pet Shelters | Petshiwu',
    description: 'Help pets in need — donate pet food and supplies to NYC shelters through Petshiwu. Every donation helps animals find loving homes.',
  },
  '/learning': {
    title: 'Pet Care Blog, Guides & Tips | Petshiwu',
    description: 'Expert pet care guides, breed information, nutrition tips, and training advice for dogs, cats, birds, fish, and reptiles from the Petshiwu team.',
  },
  '/care-guides': {
    title: 'Pet Care Guides | Petshiwu',
    description: 'Comprehensive pet care guides for dogs, cats, birds, fish, reptiles, and small animals. Expert advice from the Petshiwu team.',
  },
  '/learning/best-dog-food-sensitive-stomach': {
    title: 'Best Dog Food for Sensitive Stomachs: A 2026 Expert Guide | Petshiwu Learning',
    description:
      "Is your dog struggling with digestive issues? Discover the best dog food for sensitive stomachs, including grain-free and limited ingredient diets at Petshiwu.",
  },
  '/learning/best-dog-foods-sensitive-stomachs': {
    title: '10 Best Dog Foods for Sensitive Stomachs [Guide] | Petshiwu Learning',
    description:
      'Discover the best dog foods for sensitive stomachs. Expert-reviewed formulas with easily digestible ingredients, probiotics, and limited ingredients.',
  },

  // ── High-value SEO landing pages ──────────────────────────────────────────
  // Titles are keyword-exact matches to top GSC queries with 0 clicks

  '/high-protein-dog-food-picky-eaters': {
    title: 'Best Dog Food for Picky Eaters — High Protein Picks | Petshiwu',
    description: 'Find the best dog food for picky eaters. High-protein formulas dogs actually love — Blue Buffalo, Royal Canin, Purina Pro Plan. Free delivery NYC. Free shipping on orders $49+.',
  },
  '/best-dog-food-sensitive-stomach-diarrhea': {
    title: 'Best Dog Food for Sensitive Stomach & Diarrhea | Petshiwu',
    description: 'Vet-recommended dog food for sensitive stomachs. Easy-to-digest formulas that soothe digestive issues. Hill\'s Science Diet, Royal Canin, Purina EN. Free shipping on orders $49+.',
  },
  '/durable-dog-toys-aggressive-chewers': {
    title: 'Best Dog Toys for Aggressive Chewers — Extra Durable | Petshiwu',
    description: 'Heavy-duty dog toys built for aggressive chewers. KONG, Benebone, Nylabone, and more. Free delivery in NYC, Free shipping on orders $49+.',
  },
  '/dog-food-delivery-nyc': {
    title: 'Dog Food Delivery NYC — Same-Day & Next-Day | Petshiwu',
    description: 'Get dog food delivered anywhere in NYC. 1,000+ dog food options from top brands. Serving Queens, Brooklyn, Manhattan, Bronx & Staten Island. Free shipping on orders $49+.',
  },
  '/pet-supplies-delivery-nyc': {
    title: 'Same-Day Pet Supplies Delivery NYC — Order by 3 PM | Petshiwu',
    description: 'Same-day pet supplies delivery in NYC. Order by 3 PM weekdays (1 PM weekends), before 11 PM. Free shipping on orders $49+. Dogs, cats, birds, fish, reptiles. All 5 boroughs.',
  },
  '/dog-food-delivery-boston': {
    title: 'Dog Food Delivery Boston — Free Shipping Over $49 | Petshiwu',
    description: 'Dog food shipped to Boston in 2–5 business days. Dry, wet, puppy, senior, and vet diets. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only.',
  },
  '/cat-food-delivery-boston': {
    title: 'Cat Food Delivery Boston — Free Shipping Over $49 | Petshiwu',
    description: 'Cat food and litter shipped to Boston in 2–5 business days. Wet, dry, and specialty diets. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only.',
  },
  '/pet-supplies-delivery-boston': {
    title: 'Pet Supplies Delivery Boston — Free Shipping Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Boston in 2–5 business days. 10,000+ products for dogs, cats, birds, fish, and more. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only.',
  },
  '/organic-dog-food-boston': {
    title: 'Organic Dog Food Boston — Free Shipping Over $49 | Petshiwu',
    description: 'Organic and natural dog food shipped to Boston in 2–5 business days. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only.',
  },
  '/prescription-pet-food-boston': {
    title: 'Prescription Pet Food Boston — Vet Diets Ship Free Over $49 | Petshiwu',
    description: 'Prescription and therapeutic pet food shipped to Boston in 2–5 business days. Free shipping on orders $49+. Same-day is NYC-only.',
  },
  '/cat-litter-delivery-boston': {
    title: 'Cat Litter Delivery Boston — Free Shipping Over $49 | Petshiwu',
    description: 'Cat litter shipped to Boston in 2–5 business days. Clumping, crystal, pine, and natural litters. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only.',
  },
  '/online-pet-store-boston': {
    title: 'Online Pet Store Boston — Free Shipping Over $49 | Petshiwu',
    description: 'Online pet store for Greater Boston. 10,000+ products shipped in 2–5 business days. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only.',
  },
  '/pet-supplies-cambridge-ma': {
    title: 'Pet Supplies Cambridge MA — Ship Free Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Cambridge, MA in 2–5 business days. Dog food, cat food, litter, and 10,000+ products. Free shipping on orders $49+. No Autoship required.',
  },
  '/pet-supplies-somerville-ma': {
    title: 'Pet Supplies Somerville MA — Free Shipping Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Somerville, MA in 2–5 business days. Dog food, cat litter, treats, and more. Free over $49. No Autoship required.',
  },
  '/pet-supplies-brookline-ma': {
    title: 'Pet Supplies Brookline MA — Ship to Your Door | Petshiwu',
    description: 'Pet supplies shipped to Brookline, MA in 2–5 business days. Free shipping on orders $49+. 10,000+ products, no Autoship required.',
  },
  '/pet-supplies-south-end-boston': {
    title: 'Pet Supplies South End Boston — Free Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Boston’s South End in 2–5 business days. Free shipping on orders $49+. Full catalog, no Autoship required.',
  },
  '/pet-supplies-jamaica-plain-boston': {
    title: 'Pet Supplies Jamaica Plain Boston — Ship Free Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Jamaica Plain, Boston in 2–5 business days. Free over $49. Dog food, cat food, litter, and more.',
  },
  '/pet-supplies-seaport-boston': {
    title: 'Pet Supplies Seaport Boston — Condo Delivery | Petshiwu',
    description: 'Pet supplies shipped to Boston Seaport and Fort Point in 2–5 business days. Free shipping on orders $49+. No Autoship required.',
  },
  '/pet-supplies-allston-brighton-boston': {
    title: 'Pet Supplies Allston Brighton Boston — Free Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Allston and Brighton, Boston in 2–5 business days. Free shipping on orders $49+. Student- and apartment-friendly catalog.',
  },
  '/pet-supplies-dorchester-boston': {
    title: 'Pet Supplies Dorchester Boston — Ship Free Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Dorchester, Boston in 2–5 business days. Free shipping on orders $49+. Full catalog for dogs, cats, and more.',
  },
  '/pet-supplies-quincy-ma': {
    title: 'Pet Supplies Quincy MA — Free Shipping Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Quincy, MA in 2–5 business days. Free shipping on orders $49+. 10,000+ products, no Autoship required.',
  },
  '/pet-supplies-newton-ma': {
    title: 'Pet Supplies Newton MA — Ship Free Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Newton, MA in 2–5 business days. Free shipping on orders $49+. Premium brands and vet diets, no Autoship required.',
  },
  '/pet-supplies-east-boston': {
    title: 'Pet Supplies East Boston — Free Shipping Over $49 | Petshiwu',
    description: 'Pet supplies shipped to East Boston in 2–5 business days. Dog food, cat litter, and 10,000+ products. Free shipping on orders $49+. No Autoship required.',
  },
  '/pet-supplies-roxbury-boston': {
    title: 'Pet Supplies Roxbury Boston — Ship Free Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Roxbury, Boston in 2–5 business days. Free shipping on orders $49+. Full catalog for dogs, cats, and more.',
  },
  '/pet-supplies-charlestown-boston': {
    title: 'Pet Supplies Charlestown Boston — Free Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Charlestown, Boston in 2–5 business days. Free shipping on orders $49+. Condo- and brick-row friendly catalog.',
  },
  '/pet-supplies-medford-ma': {
    title: 'Pet Supplies Medford MA — Free Shipping Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Medford, MA in 2–5 business days. Free shipping on orders $49+. 10,000+ products, no Autoship required.',
  },
  '/pet-supplies-malden-ma': {
    title: 'Pet Supplies Malden MA — Ship Free Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Malden, MA in 2–5 business days. Free shipping on orders $49+. Full catalog, no Autoship required.',
  },
  '/pet-supplies-watertown-ma': {
    title: 'Pet Supplies Watertown MA — Free Shipping Over $49 | Petshiwu',
    description: 'Pet supplies shipped to Watertown, MA in 2–5 business days. Free shipping on orders $49+. Premium brands and everyday staples, no Autoship required.',
  },
  '/halloween': {
    title: 'Dog Halloween Costumes & Treats — The Halloween Shop | Petshiwu',
    description: 'Shop 45+ Halloween picks for dogs: costumes, dresses, tees, bandanas, spooky toys and Halloween treats. Ships nationwide in 2-5 business days, free over $49. Same-day in NYC on local stock.',
  },
  '/cat-food-delivery-nyc': {
    title: 'Cat Food Delivery NYC — Premium Brands | Petshiwu',
    description: 'Get premium cat food delivered anywhere in NYC. Wet food, dry food, prescription diets. Royal Canin, Blue Buffalo, Hill\'s Science Diet. Free shipping on orders $49+.',
  },
  '/cat-litter-delivery-nyc': {
    title: 'Cat Litter Delivery NYC — Clumping, Crystal & Natural | Petshiwu',
    description: 'Get cat litter delivered anywhere in NYC. Clumping clay, silica crystal, pine, and natural litters from top brands. Free shipping on orders $49+. Queens, Brooklyn, Manhattan & all boroughs.',
  },
  '/cat-treats-delivery-nyc': {
    title: 'Cat Treats Delivery NYC — Freeze-Dried, Crunchy & Soft | Petshiwu',
    description: 'Get premium cat treats delivered anywhere in NYC. Freeze-dried, soft chews, crunchy, and dental treats. Top brands, fast delivery. Free shipping on orders $49+.',
  },
  '/small-pet-supplies-delivery-nyc': {
    title: 'Small Pet Supplies Delivery NYC — Rabbits, Hamsters, Guinea Pigs | Petshiwu',
    description: 'Small pet supplies delivered to all NYC boroughs — food, bedding, cages, toys, and accessories for rabbits, hamsters, guinea pigs, and ferrets. Free shipping on orders $49+.',
  },
  '/bird-food-delivery-nyc': {
    title: 'Bird Food & Supplies Delivery NYC — All Bird Species | Petshiwu',
    description: 'Bird food and supplies delivered anywhere in NYC. Seed mixes, pellets, treats, and accessories for parakeets, cockatiels, parrots, and wild birds. Free shipping on orders $49+.',
  },
  '/online-pet-store-nyc': {
    title: 'Pet Delivery for NYC — 10,000+ Products | Petshiwu',
    description: 'NYC pet delivery from our platform with 10,000+ products for dogs, cats, birds, fish & more. Fast delivery across all 5 boroughs. Free shipping on orders $49+.',
  },
  '/affordable-pet-food-nyc': {
    title: 'Affordable Pet Food & Supplies NYC — Free Delivery Over $49 | Petshiwu',
    description: 'Get quality pet food at great prices delivered in NYC. Premium brands without the premium markup. Free shipping on orders $49+. Queens, Brooklyn, Manhattan, Bronx, Staten Island.',
  },
  '/raw-dog-food-nyc': {
    title: 'Raw Dog Food NYC — Freeze-Dried & Air-Dried Raw Delivery | Petshiwu',
    description: 'Raw dog food delivered to all NYC boroughs. Freeze-dried raw, air-dried raw, and raw-inspired formulas. No frozen storage required. Free shipping on orders $49+.',
  },
  '/organic-cat-food-nyc': {
    title: 'Organic Cat Food NYC — Natural & Non-GMO Delivery | Petshiwu',
    description: 'Organic and natural cat food delivered to all NYC boroughs. No artificial preservatives, no by-products. Wellness, Blue Buffalo, Purina and more. Free delivery over $49.',
  },
  '/luxury-pet-accessories-nyc': {
    title: 'Luxury Pet Accessories NYC — Premium Supplies Delivered | Petshiwu',
    description: 'Premium and luxury pet accessories delivered to NYC. Orthopedic beds, gourmet treats, designer collars, high-end grooming tools. Free delivery over $49 to all 5 boroughs.',
  },
  '/pet-food-delivery-nyc': {
    title: 'Pet Food Delivery NYC — Never Run Out of Your Pet\'s Favorites | Petshiwu',
    description: 'Keep your pet stocked with their favorite food delivered in NYC. Easy reordering, no subscription traps. Free delivery over $49. Queens, Brooklyn, Manhattan, Bronx, Staten Island.',
  },
  '/pet-store-queens-ny': {
    title: 'Pet Delivery Queens NY — Delivery to Jackson Heights, Flushing & All of Queens | Petshiwu',
    description: 'Queens pet delivery from our platform. Free delivery throughout Queens — Jackson Heights, Flushing, Astoria, Forest Hills, Jamaica and more. 10,000+ products for dogs, cats, birds, fish and more.',
  },
  '/pet-supplies-near-me-nyc': {
    title: 'Pet Supplies Near Me — NYC Delivery to Your Door | Petshiwu',
    description: 'Looking for pet supplies near you in NYC? Petshiwu delivers to your door — Queens, Brooklyn, Manhattan, Bronx, Staten Island. 10,000+ products, free delivery over $49.',
  },
  '/investors': {
    title: 'Invest in Petshiwu — NYC Pet Delivery Startup',
    description: 'Petshiwu is building the premier pet supply delivery brand for NYC and beyond. Learn about our growth strategy, market opportunity, and how to invest.',
  },
  '/innovation': {
    title: 'Smart Shopping Technology | Petshiwu',
    description: 'See how Petshiwu uses AI, voice search, visual search, and live same-day ZIP checks to get vet-quality pet supplies to NYC doors faster.',
  },
  '/neural': {
    title: 'Neural Twin Scan | Petshiwu',
    description: 'Scan your pet’s photo. Petshiwu Neural builds a live biometric twin and matches a same-day product kit from 10,000+ SKUs.',
  },
  '/scan': {
    title: 'Neural Twin Scan | Petshiwu',
    description: 'Scan your pet’s photo. Petshiwu Neural builds a live biometric twin and matches a same-day product kit from 10,000+ SKUs.',
  },
  '/tech': {
    title: 'Smart Shopping Technology | Petshiwu',
    description: 'See how Petshiwu uses AI, voice search, visual search, and live same-day ZIP checks to get vet-quality pet supplies to NYC doors faster.',
  },
  '/sell-with-us': {
    title: 'Sell With Us — Partner with Petshiwu',
    description: 'List your pet products on Petshiwu and reach thousands of NYC pet owners. Join our growing marketplace of premium pet brands.',
  },
  '/press': {
    title: 'Petshiwu Press & Newsroom | NYC Pet Supplier Coverage',
    description: "Press releases, news coverage, and media resources for Petshiwu — Jackson Heights, Queens-based pet supply delivery service with no-autoship FREEDOM20 pricing model.",
  },
  '/symptom-checker': {
    title: 'Pet Symptom Checker | Is It an Emergency? NYC Vet Triage Tool',
    description: 'Free interactive pet symptom checker. Answer a few questions and we will help you decide: monitor at home, call your vet, or go to the emergency vet. For dogs and cats.',
  },

  // ── NYC Borough Landing Pages ─────────────────────────────────────────────
  '/pet-supplies-queens-ny': {
    title: 'Pet Supplies Queens NY — Delivery to Flushing, Astoria, Jackson Heights & All of Queens | Petshiwu',
    description: "Queens' pet delivery platform, based in Jackson Heights. Fast delivery to Flushing, Astoria, Forest Hills, Jamaica, Bayside & every Queens neighborhood. 10,000+ products, Free shipping on orders $49+.",
  },
  '/pet-supplies-brooklyn-ny': {
    title: 'Pet Supplies Brooklyn NY — Delivery to Williamsburg, Park Slope & All of Brooklyn | Petshiwu',
    description: "Brooklyn's pet delivery platform. Fast delivery to Williamsburg, Park Slope, Bushwick, Flatbush, Bay Ridge & every Brooklyn neighborhood. 10,000+ products, Free shipping on orders $49+.",
  },
  '/pet-supplies-manhattan-ny': {
    title: 'Pet Supplies Manhattan NYC — Delivery to Upper West Side, Harlem & All of Manhattan | Petshiwu',
    description: "Manhattan pet supply delivery. Upper West Side, Upper East Side, Harlem, Hell's Kitchen, Chelsea, Tribeca & more. 10,000+ products, Free shipping on orders $49+.",
  },
  '/pet-supplies-bronx-ny': {
    title: 'Pet Supplies Bronx NY — Delivery to Fordham, Riverdale, Hunts Point & All of the Bronx | Petshiwu',
    description: 'Bronx pet supply delivery. Fordham, Riverdale, Hunts Point, Mott Haven, Pelham Bay & more. 10,000+ products from top brands. Free shipping on orders $49+.',
  },
  '/pet-supplies-staten-island-ny': {
    title: 'Pet Supplies Staten Island NY — Delivery to St. George, Tottenville & All of Staten Island | Petshiwu',
    description: 'Staten Island pet supply delivery. St. George, Tottenville, New Dorp, Stapleton & all neighborhoods. 10,000+ products from top brands. Free shipping on orders $49+.',
  },
  '/pet-supplies-jackson-heights-ny': {
    title: "Pet Supplies Jackson Heights NY — Local Delivery from Your Neighborhood Delivery Company | Petshiwu",
    description: "Petshiwu is based in Jackson Heights, Queens. Local pet supply delivery to Jackson Heights, Elmhurst, Woodside & surrounding neighborhoods. 10,000+ products. Free shipping on orders $49+.",
  },
  '/pet-supplies-williamsburg-brooklyn-ny': {
    title: "Pet Supplies Williamsburg Brooklyn NY — Same-Day Delivery | Petshiwu",
    description: "Pet supply delivery to Williamsburg, Brooklyn. Dog food, cat food, pet accessories delivered to North Side, South Side, East Williamsburg & Greenpoint. 10,000+ products, Free shipping on orders $49+.",
  },
  '/pet-supplies-park-slope-brooklyn-ny': {
    title: "Pet Supplies Park Slope Brooklyn NY — Delivery to Your Door | Petshiwu",
    description: "Pet supply delivery to Park Slope, Brooklyn. Premium dog food, cat food, organic and natural pet products delivered to your Park Slope home. 10,000+ products, Free shipping on orders $49+.",
  },
  '/pet-supplies-upper-west-side-nyc': {
    title: "Pet Supplies Upper West Side NYC — Delivery to Your Manhattan Apartment | Petshiwu",
    description: "Pet supply delivery to the Upper West Side, Manhattan. Premium dog food, cat food, and pet accessories delivered to your UWS apartment. 10,000+ products, Free shipping on orders $49+.",
  },
  '/pet-supplies-dumbo-brooklyn-ny': {
    title: "Pet Supplies DUMBO Brooklyn NY — Delivery to Your Apartment | Petshiwu",
    description: "Pet supply delivery to DUMBO, Brooklyn Heights, and Vinegar Hill. Premium dog food, cat food, and pet accessories delivered fast. 10,000+ products, Free shipping on orders $49+.",
  },
  '/pet-supplies-long-island-city-queens-ny': {
    title: "Pet Supplies Long Island City Queens NY — Fast Delivery | Petshiwu",
    description: "Pet supply delivery to Long Island City, Queens. Dog food, cat food, and pet supplies delivered to LIC, Hunters Point, Sunnyside & Woodside. 10,000+ products, Free shipping on orders $49+.",
  },
  '/pet-supplies-soho-nyc': {
    title: "Pet Supplies SoHo NYC — Premium Delivery to Your Manhattan Loft | Petshiwu",
    description: "Pet supply delivery to SoHo, Tribeca, NoHo, and Lower Manhattan. Luxury and premium dog food, cat food, and pet accessories delivered to your SoHo loft. 10,000+ products, Free shipping on orders $49+.",
  },
  '/pet-supplies-astoria-queens-ny': {
    title: "Pet Supplies Astoria Queens NY — Local Delivery | Petshiwu",
    description: "Pet supply delivery to Astoria, Queens. Dog food, cat food, and pet accessories delivered to Astoria, Long Island City, Ditmars, and Steinway. Queens-based service. 10,000+ products, Free shipping on orders $49+.",
  },
  ...shopBrandStaticPages(),
};

/**
 * Build HTML for pages not backed by DB data — injects correct canonical,
 * title, description, AND og/twitter tags so every page shares correctly.
 */
/**
 * Converts a URL slug into a human-readable product name.
 * "hills-science-diet-adult-dog-food" → "Hills Science Diet Adult Dog Food"
 */
const slugToTitle = (slug: string): string =>
  slug
    .split('-')
    .map(w => w.length > 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w)
    .join(' ');

const buildGenericPageHtml = (template: string, reqPath: string, reqOriginalUrl: string | undefined, res: Response): string => {
  const cleanPath = reqPath.split('?')[0]; // strip query string from canonical
  // FIX: Use req.originalUrl (or req.url) for query detection — req.path strips query
  // in Express, so the previous `hasQueryString = reqPath !== cleanPath` was always false.
  const hasQueryString = !!(reqOriginalUrl && reqOriginalUrl.includes('?'));
  const canonicalUrl = cleanPath === '/' ? BASE : `${BASE}${cleanPath}`;

  // For product URLs (3+ segments like /:petType/:category/:product-slug),
  // generate a unique title from the slug rather than the generic site title.
  // This means even if MongoDB is unreachable, every product page gets a distinct
  // title that Google can use for indexing.
  const segments = cleanPath.replace(/^\//, '').split('/').filter(Boolean);
  const PET_TYPES = new Set(['dog', 'cat', 'bird', 'fish', 'reptile', 'small-pet', 'small-animal', 'other-animals']);
  const isProductPath = segments.length >= 3 && PET_TYPES.has(segments[0]);

  let meta = STATIC_PAGES[cleanPath];

  if (!meta && isProductPath) {
    const productSlug = segments[segments.length - 1];
    const productName = slugToTitle(productSlug);
    const petType = segments[0];
    meta = {
      title: productSearchTitle({ name: productName }),
      description: productSearchDescription({ name: productName, petType }),
    };
  }

  const finalMeta = meta ?? {
    title: 'Premium Pet Food & Supplies | Petshiwu',
    description: 'Shop premium pet food, toys, and supplies for all pets at Petshiwu. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Free shipping on orders $49+.',
  };

  let html = cleanPath === '/' ? template : prepareNonHomeTemplate(template);
  html = injectTitle(html, finalMeta.title);
  html = injectDescription(html, finalMeta.description);
  html = injectCanonical(html, canonicalUrl);
  html = injectHreflang(html, canonicalUrl);
  html = injectOgTags(html, finalMeta.title, finalMeta.description, canonicalUrl);
  // Unique H1 for non-homepage routes so Google never sees the homepage tagline
  // as the first H1 on /dog, /cat, learning, etc.
  let h1Text: string;
  if (finalMeta.title && finalMeta.title !== 'Premium Pet Food & Supplies | Petshiwu') {
    h1Text = finalMeta.title.replace(/\s*\|\s*Petshiwu\s*$/i, '').trim();
  } else if (segments.length === 1) {
    const seg = segments[0];
    h1Text = seg.charAt(0).toUpperCase() + seg.slice(1).replace(/-/g, ' ');
  } else if (isProductPath) {
    const productSlug = segments[segments.length - 1];
    h1Text = slugToTitle(productSlug);
  } else if (segments[0] === 'learning' && segments[1]) {
    h1Text = slugToTitle(segments[1]);
  } else {
    h1Text = finalMeta.title.replace(/\s*\|\s*Petshiwu\s*$/i, '').trim() || 'Petshiwu';
  }
  if (cleanPath !== '/') {
    const rootBody =
      cleanPath === '/delivery-zips'
        ? buildNextDayZipDirectoryHtml()
        : `<main><h1>${esc(h1Text)}</h1><p>${esc(finalMeta.description)}</p><p><a href="${BASE}/products">Shop products</a> · <a href="${BASE}">Home</a></p></main>`;
    if (html.includes('<div id="root"></div>')) {
      html = html.replace('<div id="root"></div>', () => `<div id="root">${rootBody}</div>`);
    } else {
      html = html.replace(/<div id="root">[\s\S]*?<\/div>/, () => `<div id="root">${rootBody}</div>`);
    }
  }
  // FIX: Inject X-Robots-Tag noindex for any URL with query string. Filter/pagination/sort
  // variants are duplicates of the base URL — by stripping them from canonical we
  // consolidate, but Google also needs to know NOT to index them. The frontend
  // React components (PetType, Learning, Products) already add noindex via React
  // Helmet — but that's post-hydration, and Google may pick up the first-wave HTML
  // canonical. X-Robots-Tag is the canonical noindex signal in HTTP headers, and
  // works even if the client-side JS hasn't run.
  if (hasQueryString) {
    const queryRobots = 'noindex, follow, max-image-preview:large';
    html = html.replace(
      /<meta\b[^>]*\bname=["']robots["'][^>]*>/gi,
      `<meta name="robots" content="${queryRobots}" />`
    );
    html = html.replace(
      /<meta\b[^>]*\bname=["']googlebot["'][^>]*>/gi,
      `<meta name="googlebot" content="${queryRobots}" />`
    );
    // If the template has no robots metadata, inject synchronized directives before </head>.
    if (!/<meta\s+name=["']robots["']/i.test(html)) {
      html = html.replace(
        '</head>',
        `<meta name="robots" content="${queryRobots}" />\n</head>`
      );
    }
    if (!/<meta\s+name=["']googlebot["']/i.test(html)) {
      html = html.replace(
        '</head>',
        `<meta name="googlebot" content="${queryRobots}" />\n</head>`
      );
    }
  }

  // Doorway-page noindex: unknown single-segment URLs (thin keyword landings
  // that are not a real App.tsx route). Real NYC landing pages in
  // INDEXABLE_LANDING_PATHS must stay indexable.
  const isSingleSegment = segments.length === 1;
  const isLegitimateSingle = ['products', 'learning', 'care-guides', 'about',
      'faq', 'returns', 'return-policy', 'donate', 'search', 'symptom-checker', 'press',
      'investors', 'sell-with-us', 'vendors', 'partners', 'other-animals', 'shop',
      'privacy', 'privacy-policy', 'terms', 'terms-of-service', 'shipping', 'shipping-policy', 'delivery-zips', 'contact', 'brand'].includes(segments[0] || '')
    || PET_TYPES.has(segments[0] || '')
    || INDEXABLE_LANDING_PATHS.has(cleanPath);
  const isDoorway = isSingleSegment && !isLegitimateSingle && !isProductPath;

  if (isDoorway) {
    html = html.replace(
      /<meta name="robots" content="[^"]*"\s*\/?>/,
      '<meta name="robots" content="noindex, follow" />'
    );
    if (!/<meta\s+name=["']robots["']/i.test(html)) {
      html = html.replace(
        '</head>',
        '<meta name="robots" content="noindex, follow" />\n</head>'
      );
    }
    res.setHeader('X-Robots-Tag', 'noindex');
  }
  return html;
};

type PageType =
  | { type: 'product'; slug: string }
  | { type: 'blog'; slug: string }
  | { type: 'static-learning'; slug: string }
  | { type: 'care-guide'; slug: string }
  | { type: 'category'; slug: string }
  | { type: 'neighborhood'; slug: string; categorySlug: string; neighborhoodName: string; borough: string; nearbyAreas: string }
  | null;

// Canonical neighborhood × category lookup shared with the classifier and sitemap.
// Historical bot-only families are intentionally not recognized here, so they
// resolve as real 404/noindex routes instead of generic 200 pages.

const matchRoute = (pathname: string): PageType => {
  // Strip leading slash
  const p = pathname.replace(/^\//, '');
  const segments = p.split('/').filter(Boolean);

  if (segments.length === 0) return null;

  // /learning/:slug — static React guides are not CMS blogs
  if (segments[0] === 'learning' && segments.length === 2) {
    if (isStaticLearningSlug(segments[1])) return { type: 'static-learning', slug: segments[1] };
    return { type: 'blog', slug: segments[1] };
  }

  // /care-guides/:slug
  if (segments[0] === 'care-guides' && segments.length === 2)
    return { type: 'care-guide', slug: segments[1] };

  // /category/:slug
  if (segments[0] === 'category' && segments.length === 2)
    return { type: 'category', slug: segments[1] };

  // /products/:slug
  if (segments[0] === 'products' && segments.length === 2)
    return { type: 'product', slug: segments[1] };

  // /:petType/:categorySlug — category under petType (e.g. /dog/dog-food)
  const PET_TYPES = new Set(['dog','cat','bird','fish','reptile','small-pet','small-animal','other-animals','products']);
  if (segments.length === 2 && PET_TYPES.has(segments[0]))
    return { type: 'category', slug: segments[1], petType: segments[0] } as any;

  // Neighborhood × Category pages — /[category]-[neighborhood]-[borough]
  // Must check before /:petType catch-all
  if (segments.length === 1) {
    const neighborhoodEntry = getNeighborhoodRoute(pathname);
    if (neighborhoodEntry) {
      return {
        type: 'neighborhood',
        slug: neighborhoodEntry.slug,
        categorySlug: neighborhoodEntry.categorySlug,
        neighborhoodName: neighborhoodEntry.neighborhoodName,
        borough: neighborhoodEntry.borough,
        nearbyAreas: neighborhoodEntry.nearbyAreas,
      };
    }
  }

  // /:petType/:categorySlug+/:productSlug — product URL (3+ segments)
  if (segments.length >= 3) {
    const productSlug = segments[segments.length - 1];
    return { type: 'product', slug: productSlug };
  }

  return null;
};

// ---------------------------------------------------------------------------
// Data fetchers
// ---------------------------------------------------------------------------

/** Races a DB query against a timeout so bots fail fast if MongoDB is unreachable */
const withTimeout = <T>(promise: Promise<T>, ms = 3000): Promise<T> => {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`DB timeout after ${ms}ms`)), ms)
  );
  return Promise.race([promise, timeout]);
};

/**
 * Build the single canonical product path: /{petType}/{immediateCategorySlug}/{slug}.
 * Returns null when petType or category slug is missing (so we never redirect to an
 * ambiguous 2-segment path that would collide with a category route).
 */
export const buildCanonicalProductPath = (product: any): string | null => {
  const slug = typeof product?.slug === 'string' ? product.slug.trim() : '';
  const rawPet = typeof product?.petType === 'string' ? product.petType.trim() : '';
  const petType = rawPet ? canonicalPetSlug(rawPet) : '';
  const categorySlug = product?.category && typeof product.category === 'object'
    ? (typeof product.category.slug === 'string' ? product.category.slug.trim() : '')
    : '';
  if (!slug || !petType || !categorySlug) return null;
  return `/${petType}/${categorySlug}/${slug}`;
};

/** Normalize a request path for canonical comparison (decode, drop query + trailing slash). */
export const normalizeReqPath = (p: string): string => {
  let path = (p || '/').split('?')[0] || '/';
  try { path = decodeURIComponent(path); } catch { /* keep raw if malformed */ }
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path || '/';
};

/**
 * Given a request path and the resolved product, return the canonical path to
 * 301-redirect to, or null when the request is already canonical (no redirect).
 * Loop-free by construction: the canonical path resolves to the same product,
 * whose canonical equals itself.
 */
export const productRedirectTarget = (reqPath: string, product: any): string | null => {
  const canonical = buildCanonicalProductPath(product);
  if (!canonical) return null;
  return normalizeReqPath(reqPath) !== canonical ? canonical : null;
};

const fetchProduct = async (slug: string) => {
  return withTimeout(
    Product.findOne({ slug, isActive: true })
      .select('name slug description brand images basePrice compareAtPrice averageRating totalReviews inStock totalStock petType category createdAt updatedAt variants.sku variants.price variants.stock')
      .populate({ path: 'category', select: 'name slug' })
      .lean()
      .exec()
  );
};

const fetchBlog = async (slug: string) => {
  return withTimeout(
    Blog.findOne({ slug, isPublished: true })
      .select('title slug excerpt content featuredImage metaTitle metaDescription speakable author authorByline authorProfileUrl publishedAt createdAt updatedAt')
      .populate({ path: 'author', select: 'name' })
      .lean()
      .exec()
  );
};

const fetchCareGuide = async (slug: string) => {
  return withTimeout(
    CareGuide.findOne({ slug, isPublished: true })
      .select('title slug excerpt content featuredImage metaDescription petType sections author publishedAt createdAt updatedAt')
      .populate({ path: 'author', select: 'name' })
      .lean()
      .exec()
  );
};

const fetchCategory = async (slug: string, petType?: string, categoryId?: unknown) => {
  const base: Record<string, unknown> = categoryId
    ? { _id: categoryId, isActive: true }
    : { slug, isActive: true };
  const withPet = petType ? { ...base, petType: canonicalPetSlug(petType) } : base;

  // Category slugs are only unique per petType (e.g. "dry-food" exists for both
  // dog and cat), so always resolve with petType first. Falling back to the
  // petType-agnostic query is what served the CAT "Dry Food" category on
  // /dog/dry-food, hiding the 637-product dog category from crawlers.
  const exact = await withTimeout(
    Category.findOne(withPet)
      .select('name slug description petType')
      .lean()
      .exec()
  );
  if (exact || !petType) return exact;

  const canonicalOnly = await withTimeout(
    Category.findOne({ ...withPet, petType: petType.toLowerCase().trim() })
      .select('name slug description petType')
      .lean()
      .exec()
  );
  if (canonicalOnly) return canonicalOnly;

  const fallback = await withTimeout(
    Category.findOne(base)
      .select('name slug description petType')
      .lean()
      .exec()
  );
  if (fallback) {
    logger.warn(
      `[BOT RENDER] Category "${slug}" has no record for petType "${petType}" ` +
        `(resolved ${fallback.petType} instead). Serving the petType-agnostic match.`
    );
  }
  return fallback;
};

const collectionProductQuery = (): Record<string, unknown> => ({
  isActive: true,
  $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }],
});

const petTypeQueryValue = (petType?: string): unknown => {
  if (!petType || petType === 'all' || petType === 'products') return undefined;
  const canonical = canonicalPetSlug(petType);
  if (canonical === 'small-animal' || petType === 'small-pet') {
    return { $in: ['small-animal', 'small-pet'] };
  }
  return petType;
};

const fetchCollectionProducts = async (opts: {
  petType?: string;
  categoryId?: unknown;
  limit?: number;
}): Promise<any[]> => {
  const query: Record<string, unknown> = collectionProductQuery();
  const pet = petTypeQueryValue(opts.petType);
  if (pet) query.petType = pet;
  if (opts.categoryId) query.category = opts.categoryId;
  return withTimeout(
    Product.find(query)
      .select('name slug basePrice variants.price brand petType description category')
      .populate({ path: 'category', select: 'name slug' })
      .sort({ averageRating: -1, inStock: -1, createdAt: -1 })
      .limit(opts.limit ?? 40)
      .lean()
      .exec()
  );
};

const fetchPetTypeCategories = async (petType: string): Promise<any[]> => {
  const pet = petTypeQueryValue(petType);
  const query: Record<string, unknown> = { isActive: true };
  if (pet) query.petType = pet;
  return withTimeout(
    Category.find(query)
      .select('name slug petType')
      .sort({ position: 1, name: 1 })
      .limit(40)
      .lean()
      .exec()
  );
};

// ---------------------------------------------------------------------------
// HTML builders
// ---------------------------------------------------------------------------

const BASE = 'https://www.petshiwu.com';

const PET_HUB_PATHS = new Set([
  '/dog',
  '/cat',
  '/bird',
  '/fish',
  '/reptile',
  '/small-animal',
  '/small-pet',
  '/other-animals',
]);

export const SHOP_DEPARTMENT_LINKS: Array<{ path: string; name: string }> = [
  { path: '/dog', name: 'Dog supplies' },
  { path: '/cat', name: 'Cat supplies' },
  { path: '/dog/food', name: 'Dog food' },
  { path: '/cat/food', name: 'Cat food' },
  { path: '/dog/dry-food', name: 'Dry dog food' },
  { path: '/products', name: 'All products' },
  { path: '/brand', name: 'Shop brands' },
];

/** Absolute canonical product URL, or null when the record cannot build one. Never /products/{slug}. */
export const canonicalProductHref = (product: any): string | null => {
  const path = buildCanonicalProductPath(product);
  return path ? `${BASE}${path}` : null;
};

/** Price Google Shopping must see in first-wave HTML (not only after React hydrates). */
export const productOfferPrice = (product: {
  basePrice?: number;
  variants?: Array<{ price?: number }>;
}): number => {
  const base = Number(product.basePrice);
  if (Number.isFinite(base) && base > 0) return base;
  const variant = (product.variants || []).find((item) => Number(item.price) > 0);
  const variantPrice = Number(variant?.price);
  return Number.isFinite(variantPrice) && variantPrice > 0 ? variantPrice : 0;
};

export const productAnchorHtml = (product: any): string => {
  const href = canonicalProductHref(product);
  const name = product?.name;
  if (!href || !name) return '';
  // Use the shared resolver so a product whose basePrice is 0 but whose variants
  // carry real prices (the majority of the catalog) never renders "$0.00".
  const resolved = productOfferPrice(product);
  const price = resolved > 0 ? ` — $${resolved.toFixed(2)}` : '';
  const brand = product.brand ? ` by ${esc(String(product.brand))}` : '';
  return `<li><a href="${href}">${esc(String(name))}${brand}${price}</a></li>`;
};

export const productAnchorsHtml = (products: any[]): string =>
  (products || []).map(productAnchorHtml).filter(Boolean).join('\n');

export const buildShopDepartmentLinkHtml = (): string => {
  const links = SHOP_DEPARTMENT_LINKS.map(
    (item) => `<li><a href="${BASE}${item.path}">${esc(item.name)}</a></li>`
  ).join('');
  return `<h2>Shop pet supplies</h2><ul>${links}</ul>`;
};

const productItemListSchema = (name: string, products: any[]) => {
  const items = (products || []).filter((p) => canonicalProductHref(p) && p?.name);
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    numberOfItems: items.length,
    itemListElement: items.map((p: any, i: number) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: canonicalProductHref(p),
      name: p.name,
    })),
  };
};


/** Prefer variant.stock. Missing totalStock used to emit OutOfStock to Googlebot. */
export const productOfferInStock = (product: {
  inStock?: boolean;
  totalStock?: number;
  variants?: Array<{ stock?: number }>;
}): boolean => {
  return plannedStock(product).inStock;
};

export const buildProductHtml = (template: string, product: any, slug: string): string => {
  const price: number = productOfferPrice(product);
  const inStock: boolean = productOfferInStock(product);
  const image: string = resolveShareImage(product.images?.[0]);
  const images: string[] = (product.images ?? [])
    .slice(0, 10)
    .map((img: unknown) => resolveShareImage(img));
  const brandName: string = product.brand?.trim() || 'Petshiwu';
  
  // Deduplicate brand from product name ONLY if the brand is literally repeated twice
  // e.g. "Purina ONE Purina® ONE® Adult Dog Dry Food" → "Purina® ONE® Adult Dog Dry Food"
  // Do NOT strip "Whisker City® Black Mesh..." → brand appears once, keep it in the title
  let productName = decodeEntities(decodeEntities(product.name ?? ''));
  if (brandName && productName.length > brandName.length * 2) {
    // Only strip when the brand name appears at the very start AND also again right after
    const dupPattern = new RegExp(`^${escRegex(brandName)}\\s+${escRegex(brandName)}`, 'i');
    if (dupPattern.test(productName)) {
      productName = productName.substring(brandName.length).trim();
    }
  }
  
  // GSC Merchant listings requires a NON-EMPTY Product.description. 805 products
  // have blank/whitespace DB descriptions — trim the cleaned value and fall back
  // whenever it ends up empty, otherwise we serve description: " " which Google
  // rejects as "Missing field 'description'".
  const cleanedDbDesc: string = product.description ? clean(product.description).trim() : '';
  const rawDesc: string =
    cleanedDbDesc || `${productName} — premium pet supplies at Petshiwu.`;
  const nationwideItem = Array.isArray(product.tags)
    && product.tags.some((tag: unknown) => String(tag).toLowerCase() === 'topdawg');

  const categoryName = typeof product.category === 'object' ? product.category?.name : product.category;
  const categorySlug = typeof product.category === 'object' ? product.category?.slug : undefined;
  const petType: string = product.petType ?? '';
  const petLabel = petType === 'cat' ? 'Cat' : petType === 'dog' ? 'Dog' : 'Other Animals';

  const productUrl = `${BASE}/${petType}${categorySlug ? `/${categorySlug}` : ''}/${slug}`;

  const title = productSearchTitle({ name: productName, brand: brandName, inStock });
  const description = productSearchDescription({
    description: rawDesc,
    brand: brandName,
    name: productName,
    petType,
    inStock,
  });
  const mpn = merchantMpn(product.variants?.[0]?.sku);

  // JSON-LD Product schema
  const productSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: productName,
    description: rawDesc.substring(0, 500),
    image: images.length > 1 ? images : (images[0] ?? DEFAULT_OG_IMAGE),
    brand: { '@type': 'Brand', name: brandName },
    sku: mpn || String(product._id),
    offers: {
      '@type': 'Offer',
      url: productUrl,
      priceCurrency: 'USD',
      price: price.toFixed(2),
      priceValidFrom: new Date(product.updatedAt || product.createdAt || Date.now()).toISOString().split('T')[0],
      priceValidUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: 'Petshiwu', url: BASE },
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'US',
        returnPolicyCountry: 'US',
        returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: 365,
        returnMethod: 'https://schema.org/ReturnByMail',
        returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
        merchantReturnLink: `${BASE}/return-policy`,
      },
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingRate: {
          '@type': 'MonetaryAmount',
          value: price >= 49 ? '0' : '7',
          currency: 'USD',
        },
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'US' },
        deliveryTime: {
          '@type': 'ShippingDeliveryTime',
          handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: nationwideItem ? 1 : 0, unitCode: 'DAY' },
          transitTime: {
            '@type': 'QuantitativeValue',
            minValue: nationwideItem ? 3 : 0,
            maxValue: 5,
            unitCode: 'DAY',
          },
        },
      },
    },
  };
  if (mpn) productSchema.mpn = mpn;

  if ((product.averageRating ?? 0) > 0 && (product.totalReviews ?? 0) > 0) {
    productSchema.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: product.averageRating.toFixed(1),
      reviewCount: product.totalReviews,
      bestRating: 5,
      worstRating: 1,
    };
  }

  // BreadcrumbList
  const breadcrumbItems: unknown[] = [
    { '@type': 'ListItem', position: 1, name: 'Home', item: BASE },
    ...(petType ? [{ '@type': 'ListItem', position: 2, name: petLabel, item: `${BASE}/${petType}` }] : []),
    ...(categoryName && categorySlug ? [{ '@type': 'ListItem', position: 3, name: categoryName, item: `${BASE}/${petType}/${categorySlug}` }] : []),
    { '@type': 'ListItem', position: petType && categorySlug ? 4 : petType ? 3 : 2, name: product.name, item: productUrl },
  ];

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  };

  const injectedTags = `
  <!-- Bot renderer: product-specific meta -->
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${esc(image)}" />
  <meta property="og:url" content="${esc(productUrl)}" />
  <meta property="og:type" content="product" />
  <meta property="product:price:amount" content="${price.toFixed(2)}" />
  <meta property="product:price:currency" content="USD" />
  <meta property="product:availability" content="${inStock ? 'in stock' : 'out of stock'}" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${esc(image)}" />
  <script type="application/ld+json">${JSON.stringify(productSchema)}</script>
  <script type="application/ld+json">${JSON.stringify(breadcrumbSchema)}</script>`;

  const stockLabel = inStock ? '✓ In Stock' : 'Out of Stock';
  const stockColor = inStock ? '#2e7d32' : '#c62828';
  const priceDisplay = price > 0 ? `$${price.toFixed(2)}` : '';
  const compareDisplay = (product.compareAtPrice ?? 0) > price && price > 0
    ? `<s style="color:#888;font-size:0.9em">$${Number(product.compareAtPrice).toFixed(2)}</s> ` : '';
  const ratingDisplay = (product.averageRating ?? 0) > 0
    ? `<p style="margin:8px 0;color:#f5a623">★ ${Number(product.averageRating).toFixed(1)} / 5 (${product.totalReviews ?? 0} reviews)</p>`
    : '';

  const breadcrumbHtml = [
    `<a href="${BASE}" style="color:#1976d2;text-decoration:none">Home</a>`,
    petType ? `<a href="${BASE}/${petType}" style="color:#1976d2;text-decoration:none">${petLabel}</a>` : '',
    categoryName && categorySlug ? `<a href="${BASE}/${petType}/${categorySlug}" style="color:#1976d2;text-decoration:none">${esc(categoryName)}</a>` : '',
    `<span style="color:#555">${esc(productName)}</span>`,
  ].filter(Boolean).join(' &rsaquo; ');

  const bodyContent = `
<div style="font-family:sans-serif;max-width:960px;margin:0 auto;padding:20px">
  <nav style="font-size:0.85em;margin-bottom:16px;color:#555">${breadcrumbHtml}</nav>
  <div style="display:flex;gap:32px;flex-wrap:wrap">
    ${image ? `<img src="${esc(image)}" alt="${esc(productName)}" style="max-width:320px;max-height:320px;object-fit:contain;border-radius:8px;border:1px solid #eee" loading="lazy" />` : ''}
    <div style="flex:1;min-width:240px">
      <h1 style="font-size:1.4em;margin:0 0 8px">${esc(productName)}</h1>
      ${brandName ? `<p style="margin:4px 0;color:#555">Brand: <strong>${esc(brandName)}</strong></p>` : ''}
      ${priceDisplay ? `<p style="margin:8px 0;font-size:1.5em;font-weight:700">${compareDisplay}${esc(priceDisplay)}</p>` : ''}
      <p style="margin:4px 0;color:${stockColor};font-weight:600">${stockLabel}</p>
      ${ratingDisplay}
      <p style="margin:12px 0;line-height:1.6;color:#333">${esc(rawDesc.substring(0, 500))}</p>
      <a href="${esc(productUrl)}" style="display:inline-block;margin-top:12px;padding:10px 24px;background:#1976d2;color:#fff;text-decoration:none;border-radius:6px;font-weight:600">View Product</a>
    </div>
  </div>
  <hr style="margin:24px 0;border:none;border-top:1px solid #eee" />
  <p style="color:#555;font-size:0.9em">
    ${Array.isArray(product.tags) && product.tags.some((tag: unknown) => String(tag).toLowerCase() === 'topdawg')
      ? 'Not eligible for same-day delivery - ships nationwide, arrives in 2-5 business days ($7 delivery under $49, Free shipping on orders $49+). Does not ship to Alaska or Hawaii.'
      : 'Same-day delivery in NYC on locally stocked items. Arrives in 2-5 business days everywhere else in the US. Does not ship to Alaska or Hawaii.'}
    ${petType ? `<a href="${BASE}/${petType}" style="color:#1976d2">Browse more ${petLabel} products</a> &bull;` : ''}
    ${categoryName && categorySlug ? `<a href="${BASE}/${petType}/${categorySlug}" style="color:#1976d2">${esc(categoryName)}</a>` : ''}
    <a href="${BASE}" style="color:#1976d2">Petshiwu — Ships nationwide</a>
  </p>
</div>`;

  let html = prepareNonHomeTemplate(template);
  html = injectTitle(html, title);
  html = injectDescription(html, description);
  html = injectCanonical(html, productUrl);
  html = injectHreflang(html, productUrl);
  html = injectOgTags(html, title, description, productUrl, 'product', image);
  html = injectBeforeHeadClose(html, injectedTags);
  return replaceRootAndEnsureH1(html, bodyContent, productName);
};

/**
 * Extract FAQ Q&A pairs from blog HTML content.
 * Pulls H2/H3 headings as questions and their following paragraph(s) as answers.
 * Returns up to 8 pairs — enough for a solid FAQPage schema.
 */
export const extractFaqPairs = (htmlContent: string): Array<{ question: string; answer: string }> => {
  const pairs: Array<{ question: string; answer: string }> = [];
  // Match each H2/H3 heading + content until the next heading or end
  const sections = htmlContent.split(/<h[23][^>]*>/i);
  for (const section of sections.slice(1)) {
    const headingEnd = section.indexOf('</h');
    if (headingEnd < 0) continue;
    const question = stripTags(section.substring(0, headingEnd)).trim();
    if (!question || question.length < 5 || question.length > 120) continue;
    // Grab text from paragraphs immediately following
    const afterHeading = section.substring(headingEnd);
    const paraMatches = afterHeading.match(/<p[^>]*>([\s\S]*?)<\/p>/gi);
    if (!paraMatches || paraMatches.length === 0) continue;
    const answer = stripTags(paraMatches.slice(0, 2).join(' ')).trim().replace(/\s+/g, ' ');
    if (answer.length < 20) continue;
    pairs.push({ question, answer: answer.substring(0, 500) });
    if (pairs.length >= 8) break;
  }
  return pairs;
};

export const buildBlogHtml = (template: string, blog: any): string => {
  const title = `${blog.title} | Petshiwu Learning`;
  const description = truncate(
    blog.metaDescription ?? blog.excerpt ?? stripTags(blog.content ?? '').substring(0, 160),
    160
  );
  const image = resolveShareImage(blog.featuredImage ?? blog.coverImage);
  const url = `${BASE}/learning/${blog.slug}`;

  // Extract FAQ pairs from headings + paragraphs for FAQPage schema
  const faqPairs = extractFaqPairs(blog.content ?? '');
  const faqSchema = faqPairs.length >= 2 ? {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqPairs.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  } : null;

  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: blog.title,
    description,
    image,
    url,
    author: { '@type': 'Organization', name: organizationAuthorName(blog.author) },
    publisher: {
      '@type': 'Organization',
      name: 'Petshiwu',
      logo: { '@type': 'ImageObject', url: `${BASE}/logo.png` },
    },
    datePublished: blog.publishedAt ?? blog.createdAt,
    dateModified: blog.updatedAt,
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: BASE },
      { '@type': 'ListItem', position: 2, name: 'Learning', item: `${BASE}/learning` },
      { '@type': 'ListItem', position: 3, name: blog.title, item: url },
    ],
  };

  // Build Speakable schema from blog.speakable boolean.
  // The Blog model stores `speakable: Boolean` — when true, build the JSON-LD inline.
  const speakableSchema = blog.speakable === true ? {
    '@context': 'https://schema.org',
    '@type': 'SpeakableSpecification',
    xpath: [
      '/html/head/title',
      '/html/head/meta[@name="description"]/@content'
    ]
  } : null;

  const injectedTags = `
  <!-- Bot renderer: blog-specific meta -->
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${esc(image)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:type" content="article" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${esc(image)}" />
  <script type="application/ld+json">${JSON.stringify(articleSchema)}</script>
  <script type="application/ld+json">${JSON.stringify(breadcrumbSchema)}</script>
  ${faqSchema ? `<script type="application/ld+json">${JSON.stringify(faqSchema)}</script>` : ''}
  ${speakableSchema ? `<script type="application/ld+json">${JSON.stringify(speakableSchema)}</script>` : ''}`;

  const articleHtml = sanitizeArticleHtml(blog.content || '');
  const blogExcerpt = blog.excerpt ?? stripTags(blog.content ?? '').substring(0, 400);
  const blogBodyContent = `
<div style="font-family:sans-serif;max-width:800px;margin:0 auto;padding:20px">
  <nav style="font-size:0.85em;margin-bottom:16px;color:#555">
    <a href="${BASE}" style="color:#1976d2;text-decoration:none">Home</a> &rsaquo;
    <a href="${BASE}/learning" style="color:#1976d2;text-decoration:none">Learning</a> &rsaquo;
    <span style="color:#555">${esc(blog.title)}</span>
  </nav>
  ${image !== DEFAULT_OG_IMAGE ? `<img src="${esc(image)}" alt="${esc(blog.title)}" style="max-width:100%;height:auto;border-radius:8px;margin-bottom:16px" loading="lazy" />` : ''}
  <p style="color:#555;font-size:0.9em;margin-bottom:16px">${blog.publishedAt ? new Date(blog.publishedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : ''}</p>
  ${articleHtml
    ? `<article style="line-height:1.7;color:#333;font-size:1.05em">${articleHtml}</article>`
    : `<p style="line-height:1.7;color:#333;font-size:1.05em">${esc(blogExcerpt)}</p>`}
  <hr style="margin:24px 0;border:none;border-top:1px solid #eee" />
  <p style="color:#555;font-size:0.9em"><a href="${BASE}/learning" style="color:#1976d2">More Pet Care Articles</a> &bull; <a href="${BASE}" style="color:#1976d2">Petshiwu — Ships nationwide</a></p>
</div>`;

  let html = prepareNonHomeTemplate(template);
  html = injectTitle(html, title);
  html = injectDescription(html, description);
  html = injectCanonical(html, url);
  html = injectHreflang(html, url);
  html = injectOgTags(html, title, description, url, 'article', image);
  html = injectBeforeHeadClose(html, injectedTags);
  return replaceRootAndEnsureH1(html, blogBodyContent, blog.title);
};

export const buildCareGuideHtml = (template: string, guide: any): string => {
  const title = `${guide.title} | Petshiwu Care Guides`;
  const description = truncate(
    guide.metaDescription || guide.excerpt || stripTags(guide.content ?? '').substring(0, 160) || `Care guide for ${guide.title} at Petshiwu.`,
    160
  );
  const image = resolveShareImage(guide.featuredImage ?? guide.coverImage);
  const url = `${BASE}/care-guides/${guide.slug}`;
  const articleHtml = careGuideArticleHtml(guide);
  const faqPairs = extractFaqPairs(articleHtml);
  const faqSchema = faqPairs.length >= 2 ? {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqPairs.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  } : null;

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: guide.title,
    description,
    image,
    url,
    author: { '@type': 'Organization', name: organizationAuthorName(guide.author) },
    publisher: {
      '@type': 'Organization',
      name: 'Petshiwu',
      logo: { '@type': 'ImageObject', url: `${BASE}/logo.png` },
    },
    datePublished: guide.publishedAt ?? guide.createdAt,
    dateModified: guide.updatedAt ?? guide.publishedAt ?? guide.createdAt,
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: BASE },
      { '@type': 'ListItem', position: 2, name: 'Care Guides', item: `${BASE}/care-guides` },
      { '@type': 'ListItem', position: 3, name: guide.title, item: url },
    ],
  };

  const injectedTags = `
  <!-- Bot renderer: care-guide-specific meta -->
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${esc(image)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:type" content="article" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${esc(image)}" />
  <script type="application/ld+json">${JSON.stringify(schema)}</script>
  <script type="application/ld+json">${JSON.stringify(breadcrumbSchema)}</script>
  ${faqSchema ? `<script type="application/ld+json">${JSON.stringify(faqSchema)}</script>` : ''}`;

  const guideExcerpt = guide.excerpt || stripTags(guide.content ?? '').substring(0, 400) || `Complete care guide for ${guide.title} — tips, advice, and expert information for pet owners.`;
  const guideBodyContent = `
<div style="font-family:sans-serif;max-width:800px;margin:0 auto;padding:20px">
  <nav style="font-size:0.85em;margin-bottom:16px;color:#555">
    <a href="${BASE}" style="color:#1976d2;text-decoration:none">Home</a> &rsaquo;
    <a href="${BASE}/care-guides" style="color:#1976d2;text-decoration:none">Care Guides</a> &rsaquo;
    <span style="color:#555">${esc(guide.title)}</span>
  </nav>
  ${image !== DEFAULT_OG_IMAGE ? `<img src="${esc(image)}" alt="${esc(guide.title)}" style="max-width:100%;height:auto;border-radius:8px;margin-bottom:16px" loading="lazy" />` : ''}
  ${articleHtml
    ? `<article style="line-height:1.7;color:#333;font-size:1.05em">${articleHtml}</article>`
    : `<p style="line-height:1.7;color:#333;font-size:1.05em">${esc(guideExcerpt)}</p>`}
  <hr style="margin:24px 0;border:none;border-top:1px solid #eee" />
  <p style="color:#555;font-size:0.9em"><a href="${BASE}/care-guides" style="color:#1976d2">All Care Guides</a> &bull; <a href="${BASE}" style="color:#1976d2">Petshiwu — Ships nationwide</a></p>
</div>`;

  let html = prepareNonHomeTemplate(template);
  html = injectTitle(html, title);
  html = injectDescription(html, description);
  html = injectCanonical(html, url);
  html = injectHreflang(html, url);
  html = injectOgTags(html, title, description, url, 'article', image);
  html = injectBeforeHeadClose(html, injectedTags);
  return replaceRootAndEnsureH1(html, guideBodyContent, guide.title);
};

export const buildCategoryHtml = (
  template: string,
  category: any,
  petType?: string,
  canonicalPath?: string,
  products: any[] = [],
): string => {
  const catName = category.name ?? '';
  const petSlug = petType && petType !== 'all' ? canonicalPetSlug(petType) : '';
  const petLabel = petType === 'dog' ? 'Dog' : petType === 'cat' ? 'Cat' : petType === 'bird' ? 'Bird' : petType === 'fish' ? 'Fish' : petType === 'reptile' ? 'Reptile' : petType === 'small-pet' || petType === 'small-animal' ? 'Small Pet' : '';
  const title = petLabel
    ? `${catName} — ${petLabel} Supplies Delivered NYC | Petshiwu`
    : `${catName} | Petshiwu`;
  const description = truncate(
    category.description ?? `Shop ${catName} for your ${petLabel || 'pet'} at Petshiwu. 340+ products, top brands, Free shipping on orders $49+. Serving Queens, Brooklyn, Manhattan & all NYC.`,
    160
  );

  // Use the actual request path as canonical when available (avoids mismatch
  // between nested URLs like /dog/food--treats/puppy-food and slug-only form)
  const url = canonicalPath
    ? `${BASE}${canonicalPath}`
    : petSlug
      ? `${BASE}/${petSlug}/${category.slug}`
      : `${BASE}/category/${category.slug}`;

  const breadcrumbItems: unknown[] = [
    { '@type': 'ListItem', position: 1, name: 'Home', item: BASE },
    ...(petLabel && petSlug ? [{ '@type': 'ListItem', position: 2, name: `${petLabel}s`, item: `${BASE}/${petSlug}` }] : []),
    { '@type': 'ListItem', position: petSlug ? 3 : 2, name: catName, item: url },
  ];

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  };

  const collectionSchema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: title,
    description,
    url,
  };

  const productList = productAnchorsHtml(products);
  const itemList = productItemListSchema(catName, products);
  const injectedTags = `
  <!-- Bot renderer: category-specific meta -->
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:type" content="website" />
  <script type="application/ld+json">${JSON.stringify(breadcrumbSchema)}</script>
  <script type="application/ld+json">${JSON.stringify(collectionSchema)}</script>
  ${itemList.numberOfItems > 0 ? `<script type="application/ld+json">${JSON.stringify(itemList)}</script>` : ''}`;

  const bodyContent = `
<div style="font-family:sans-serif;max-width:900px;margin:0 auto;padding:20px">
  <p>${esc(description)}</p>
  ${petSlug ? `<p><a href="${BASE}/${petSlug}">All ${esc(petLabel || petSlug)} products</a></p>` : ''}
  ${productList
    ? `<h2>Products</h2><ul style="list-style:none;padding:0;columns:2">${productList}</ul>`
    : '<p>Browse this category on Petshiwu.</p>'}
  <p><a href="${BASE}/products">Browse all products</a></p>
</div>`;

  let html = prepareNonHomeTemplate(template);
  html = injectTitle(html, title);
  html = injectDescription(html, description);
  html = injectCanonical(html, url);
  html = injectHreflang(html, url);
  html = injectOgTags(html, title, description, url);
  html = injectBeforeHeadClose(html, injectedTags);
  return replaceRootAndEnsureH1(html, bodyContent, catName);
};

export const buildPetTypeCollectionHtml = (
  template: string,
  petPath: string,
  products: any[] = [],
  categories: Array<{ name?: string; slug?: string }> = [],
): string => {
  const cleanPath = petPath.split('?')[0].replace(/\/$/, '') || '/';
  const petSlug = canonicalPetSlug(cleanPath.replace(/^\//, ''));
  const meta = STATIC_PAGES[cleanPath] ?? STATIC_PAGES[`/${petSlug}`] ?? {
    title: 'Pet Supplies | Petshiwu',
    description: 'Shop pet supplies at Petshiwu. Free shipping on orders $49+.',
  };
  const h1 = meta.title.replace(/\s*\|\s*Petshiwu\s*$/i, '').trim();
  const canonicalUrl = `${BASE}/${petSlug}`;
  const categoryList = categories
    .filter((c) => c.slug && c.name)
    .map((c) => `<li><a href="${BASE}/${petSlug}/${esc(String(c.slug))}">${esc(String(c.name))}</a></li>`)
    .join('\n');
  const productList = productAnchorsHtml(products);
  const itemList = productItemListSchema(h1, products);
  const bodyContent = `
<div style="font-family:sans-serif;max-width:900px;margin:0 auto;padding:20px">
  <p>${esc(meta.description)}</p>
  ${categoryList ? `<h2>Shop by category</h2><ul>${categoryList}</ul>` : ''}
  ${productList ? `<h2>Popular products</h2><ul style="list-style:none;padding:0;columns:2">${productList}</ul>` : ''}
  <p><a href="${BASE}/products">Browse all products</a></p>
</div>`;

  let html = prepareNonHomeTemplate(template);
  html = injectTitle(html, meta.title);
  html = injectDescription(html, meta.description);
  html = injectCanonical(html, canonicalUrl);
  html = injectHreflang(html, canonicalUrl);
  html = injectOgTags(html, meta.title, meta.description, canonicalUrl);
  if (itemList.numberOfItems > 0) {
    html = injectBeforeHeadClose(
      html,
      `<script type="application/ld+json">${JSON.stringify(itemList)}</script>`
    );
  }
  return replaceRootAndEnsureH1(html, bodyContent, h1);
};

// ---------------------------------------------------------------------------
// Neighborhood × Category page HTML builder (200 programmatic local SEO pages)
// ---------------------------------------------------------------------------
const buildNeighborhoodHtml = (
  template: string,
  slug: string,
  categorySlug: string,
  neighborhoodName: string,
  borough: string,
  nearbyAreas: string
): string => {
  const CATEGORY_LABELS: Record<string, { label: string; petLabel: string }> = {
    'dog-food-delivery': { label: 'Dog Food Delivery', petLabel: 'dog food' },
    'cat-food-delivery': { label: 'Cat Food Delivery', petLabel: 'cat food' },
    'pet-supplies-delivery': { label: 'Pet Supplies Delivery', petLabel: 'pet supplies' },
    'dog-treats-delivery': { label: 'Dog Treats & Accessories Delivery', petLabel: 'dog treats' },
    'cat-litter-delivery': { label: 'Cat Litter Delivery', petLabel: 'cat litter' },
    'cat-treats-delivery': { label: 'Cat Treats Delivery', petLabel: 'cat treats' },
    'small-pet-supplies-delivery': { label: 'Small Pet Supplies Delivery', petLabel: 'small pet supplies' },
    'bird-food-delivery': { label: 'Bird Food & Supplies Delivery', petLabel: 'bird food and supplies' },
    // 24 new categories added 2026-06-23
    'bird-supplies-delivery': { label: 'Bird Food & Supplies Delivery', petLabel: 'bird food and supplies' },
    'puppy-food-delivery': { label: 'Puppy Food Delivery', petLabel: 'puppy food' },
    'senior-dog-food-delivery': { label: 'Senior Dog Food Delivery', petLabel: 'senior dog food' },
    'wet-dog-food-delivery': { label: 'Wet Dog Food Delivery', petLabel: 'wet dog food' },
    'dry-dog-food-delivery': { label: 'Dry Dog Food Delivery', petLabel: 'dry dog food' },
    'grain-free-dog-food-delivery': { label: 'Grain-Free Dog Food Delivery', petLabel: 'grain-free dog food' },
    'raw-dog-food-delivery': { label: 'Raw Dog Food Delivery', petLabel: 'raw dog food' },
    'dog-toys-delivery': { label: 'Dog Toys Delivery', petLabel: 'dog toys' },
    'dog-beds-delivery': { label: 'Dog Beds Delivery', petLabel: 'dog beds' },
    'dog-crates-delivery': { label: 'Dog Crates Delivery', petLabel: 'dog crates' },
    'dog-grooming-delivery': { label: 'Dog Grooming Delivery', petLabel: 'dog grooming supplies' },
    'kitten-food-delivery': { label: 'Kitten Food Delivery', petLabel: 'kitten food' },
    'senior-cat-food-delivery': { label: 'Senior Cat Food Delivery', petLabel: 'senior cat food' },
    'wet-cat-food-delivery': { label: 'Wet Cat Food Delivery', petLabel: 'wet cat food' },
    'cat-litter-boxes-delivery': { label: 'Cat Litter Boxes Delivery', petLabel: 'cat litter boxes' },
    'cat-scratcher-delivery': { label: 'Cat Scratcher Delivery', petLabel: 'cat scratchers' },
    'cat-toys-delivery': { label: 'Cat Toys Delivery', petLabel: 'cat toys' },
    'cat-beds-delivery': { label: 'Cat Beds Delivery', petLabel: 'cat beds' },
    'cat-grooming-delivery': { label: 'Cat Grooming Delivery', petLabel: 'cat grooming supplies' },
    'fish-supplies-delivery': { label: 'Fish Supplies Delivery', petLabel: 'fish supplies' },
    'reptile-supplies-delivery': { label: 'Reptile Supplies Delivery', petLabel: 'reptile supplies' },
    'vet-diet-delivery': { label: 'Vet-Authorized Diet Delivery', petLabel: 'vet-authorized diets' },
    'pet-medication-delivery': { label: 'Pet Medication Delivery', petLabel: 'pet medication' },
  };
  const cat = CATEGORY_LABELS[categorySlug] ?? { label: 'Pet Supplies Delivery', petLabel: 'pet supplies' };
  const title = `${cat.label} in ${neighborhoodName}, ${borough} | Petshiwu`;
  const description = `Shop premium ${cat.petLabel} and get delivered to ${neighborhoodName}, ${borough}. Free shipping on orders $49+. Queens-based NYC delivery. 10,000+ products.`;
  const pageUrl = `${BASE}/${slug}`;
  const h1 = `${cat.label} in ${neighborhoodName}, ${borough}`;

  const pageSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: title,
    description,
    url: pageUrl,
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: BASE },
        { '@type': 'ListItem', position: 2, name: `${cat.label} NYC`, item: `${BASE}/${categorySlug}-nyc` },
        { '@type': 'ListItem', position: 3, name: `${neighborhoodName}, ${borough}`, item: pageUrl },
      ],
    },
  };

  const localBusinessSchema = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: 'Petshiwu',
    description: `Pet supply store delivering ${cat.petLabel} to ${neighborhoodName}, ${borough} and nearby ${nearbyAreas}.`,
    url: BASE,
    telephone: '+18002592605',
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Jackson Heights',
      addressRegion: 'NY',
      postalCode: '11372',
      addressCountry: 'US',
    },
    areaServed: [
      { '@type': 'City', name: 'New York City' },
      { '@type': 'Neighborhood', name: neighborhoodName },
    ],
    priceRange: '$',
  };

  const injectedTags = `
  <!-- Bot renderer: neighborhood-category page meta -->
  <meta name="description" content="${esc(description)}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${esc(pageUrl)}" />
  <meta property="og:type" content="website" />
  <script type="application/ld+json">${JSON.stringify(pageSchema)}</script>
  <script type="application/ld+json">${JSON.stringify(localBusinessSchema)}</script>`;

  const bodyContent = `
  <nav style="font-size:0.85em;color:#777;margin-bottom:12px">
    <a href="${BASE}" style="color:#1976d2">Home</a> &rsaquo;
    <span>${esc(cat.label)} NYC</span> &rsaquo;
    <span>${esc(neighborhoodName)}, ${esc(borough)}</span>
  </nav>
  <h1 style="font-size:1.7em;font-weight:700;margin:0 0 12px">${esc(h1)}</h1>
  <p style="color:#444;line-height:1.7;margin-bottom:16px">New York City is our home city. The catalog ships nationwide in 2-5 business days. Same-day delivery in NYC on locally stocked items. Free shipping on orders $49+. $7 delivery under $49. Petshiwu delivers premium ${cat.petLabel} to every address in ${esc(neighborhoodName)}, ${esc(borough)} — including nearby ${esc(nearbyAreas)}.</p>
  <a href="${BASE}/products" style="display:inline-block;padding:10px 24px;background:#1976d2;color:#fff;text-decoration:none;border-radius:6px;font-weight:600;margin-bottom:20px">Shop ${esc(cat.petLabel)} →</a>
  <p style="color:#555;font-size:0.9em"><a href="${BASE}/learning" style="color:#1976d2">Pet Care Blog</a> &bull; <a href="${BASE}" style="color:#1976d2">Petshiwu — Ships nationwide</a></p>`;

  let html = prepareNonHomeTemplate(template);
  html = injectCanonical(html, pageUrl);
  html = injectHreflang(html, pageUrl);
  html = injectTitle(html, title);
  html = injectDescription(html, description);
  html = injectOgTags(html, title, description, pageUrl);
  html = injectBeforeHeadClose(html, injectedTags);
  return replaceRootAndEnsureH1(html, bodyContent, h1);
};

// ---------------------------------------------------------------------------
// Main middleware factory
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// SSR: /products listing page — injects real product links so Google
// can discover individual product pages from the listing page.
// ---------------------------------------------------------------------------
const RETURN_POLICY_COPY = `
<p>Petshiwu offers a <strong>365-day return window</strong> from the date you receive your order. This policy applies to the United States, including buyer&apos;s remorse on unused items.</p>
<p>Return shipping is <strong>paid by the customer</strong> for customer-initiated returns. Return shipping is <strong>free</strong> if the item arrived damaged, defective, or incorrect.</p>
<h2>Return window</h2>
<p>You may return or exchange eligible items within <strong>365 days</strong> of delivery.</p>
<h2>Eligible returns</h2>
<ul>
  <li>Unused, unopened items in original packaging (buyer&apos;s remorse)</li>
  <li>Items that arrived damaged or defective</li>
  <li>Wrong items sent in error</li>
</ul>
<h2>Non-returnable items</h2>
<p>Opened food, treats, or supplements; used grooming products; clearance or final-sale items; and personalized items cannot be returned unless they arrived damaged or defective.</p>
<h2>Return cost</h2>
<p>Return shipping cost: paid by the customer. Free return shipping for damaged, defective, or incorrect items. Original outbound shipping fees are not refunded unless the return is due to our error.</p>
<h2>How to return</h2>
<p>Email <a href="mailto:support@petshiwu.com">support@petshiwu.com</a> with your order number and reason. We reply within 1–2 business days with return instructions. Mail the item back to Petshiwu, 37-68 74th St, Jackson Heights, NY 11372, United States.</p>
<h2>Refunds</h2>
<p>Refunds are issued to the original payment method within 5–10 business days after we inspect the return.</p>
`;

export const buildReturnPolicyHtml = (template: string): string => {
  const url = `${BASE}/return-policy`;
  const title = 'Return & Exchange Policy | Petshiwu';
  const description =
    '365-day returns on unused Petshiwu orders. Return shipping is paid by the customer. Free return shipping if the item is damaged, defective, or incorrect.';
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'MerchantReturnPolicy',
    name: 'Petshiwu Standard Return Policy for the United States',
    applicableCountry: 'US',
    returnPolicyCountry: 'US',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: 365,
    returnMethod: 'https://schema.org/ReturnByMail',
    returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
    merchantReturnLink: url,
    refundType: 'https://schema.org/FullRefund',
  };

  let html = prepareNonHomeTemplate(template);
  html = injectTitle(html, title);
  html = injectDescription(html, description);
  html = injectCanonical(html, url);
  html = injectHreflang(html, url);
  html = injectOgTags(html, title, description, url);
  html = injectBeforeHeadClose(html, `<script type="application/ld+json">${JSON.stringify(schema)}</script>`);
  return replaceRootAndEnsureH1(html, `<main>${RETURN_POLICY_COPY}</main>`, 'Return & Exchange Policy');
};

export const buildHomepageHtml = (template: string, products: any[] = []): string => {
  const meta = STATIC_PAGES['/'];
  const pageUrl = BASE;

  const organizationSchema = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${BASE}/#organization`,
    name: 'Petshiwu',
    url: BASE,
    logo: {
      '@type': 'ImageObject',
      url: `${BASE}/logo-square-512.png`,
      width: 512,
      height: 512,
    },
    description: 'Petshiwu is a pet delivery platform and company. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Warehouse and office only — not a store. We only deliver.',
    telephone: '+18002592605',
    email: 'support@petshiwu.com',
    address: {
      '@type': 'PostalAddress',
      streetAddress: '37-68 74th St',
      addressLocality: 'Jackson Heights',
      addressRegion: 'NY',
      postalCode: '11372',
      addressCountry: 'US',
    },
    contactPoint: {
      '@type': 'ContactPoint',
      telephone: '+18002592605',
      contactType: 'customer service',
      areaServed: 'US',
      availableLanguage: ['English', 'Spanish'],
    },
    sameAs: [
      'https://www.facebook.com/1386014131242363',
      'https://www.youtube.com/@petshiwuinc',
      'https://www.instagram.com/petshiwu',
    ],
    foundingDate: '2024',
    foundingLocation: {
      '@type': 'Place',
      name: 'Jackson Heights, Queens, New York City',
    },
  };

  const localBusinessSchema = {
    '@context': 'https://schema.org',
    '@type': ['OnlineStore', 'LocalBusiness'],
    '@id': `${BASE}/#localbusiness`,
    name: 'Petshiwu',
    url: BASE,
    image: `${BASE}/og-image.jpg`,
    logo: `${BASE}/logo-square-512.png`,
    description: 'Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items. Jackson Heights is office and warehouse only — not a store. We only deliver.',
    telephone: '+18002592605',
    email: 'support@petshiwu.com',
    address: {
      '@type': 'PostalAddress',
      streetAddress: '37-68 74th St',
      addressLocality: 'Jackson Heights',
      addressRegion: 'NY',
      postalCode: '11372',
      addressCountry: 'US',
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: 40.7489,
      longitude: -73.885,
    },
    priceRange: '$$',
    currenciesAccepted: 'USD',
    paymentAccepted: 'Credit Card, Debit Card, PayPal',
    areaServed: [
      { '@type': 'Country', name: 'United States' },
      { '@type': 'City', name: 'New York City' },
      { '@type': 'Borough', name: 'Queens' },
      { '@type': 'Borough', name: 'Brooklyn' },
      { '@type': 'Borough', name: 'Manhattan' },
      { '@type': 'Borough', name: 'Bronx' },
      { '@type': 'Borough', name: 'Staten Island' },
    ],
    sameAs: [
      'https://www.facebook.com/1386014131242363',
      'https://www.youtube.com/@petshiwuinc',
      'https://www.instagram.com/petshiwu',
    ],
  };

  const websiteSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${BASE}/#website`,
    url: BASE,
    name: 'Petshiwu',
    description: meta.description,
    publisher: { '@id': `${BASE}/#organization` },
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${BASE}/products?search={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };

  const siteNavigationSchema = {
    '@context': 'https://schema.org',
    '@type': 'SiteNavigationElement',
    name: [
      'Home',
      'Dog Supplies',
      'Cat Supplies',
      'Bird Supplies',
      'Fish Supplies',
      'All Products',
      'Pet Care Blog',
      'Dog Food Delivery NYC',
      'Cat Food Delivery NYC',
      'Pet Supplies Delivery NYC',
      'Pet Supplies Queens NY',
    ],
    url: [
      `${BASE}/`,
      `${BASE}/dog`,
      `${BASE}/cat`,
      `${BASE}/bird`,
      `${BASE}/fish`,
      `${BASE}/products`,
      `${BASE}/learning`,
      `${BASE}/dog-food-delivery-nyc`,
      `${BASE}/cat-food-delivery-nyc`,
      `${BASE}/pet-supplies-delivery-nyc`,
      `${BASE}/pet-supplies-queens-ny`,
    ],
  };

  const injectedTags = `
  <!-- Bot renderer: homepage schema -->
  <script type="application/ld+json">${JSON.stringify(organizationSchema)}</script>
  <script type="application/ld+json">${JSON.stringify(localBusinessSchema)}</script>
  <script type="application/ld+json">${JSON.stringify(websiteSchema)}</script>
  <script type="application/ld+json">${JSON.stringify(siteNavigationSchema)}</script>`;

  let html = template;
  html = injectTitle(html, meta.title);
  html = injectDescription(html, meta.description);
  html = injectCanonical(html, pageUrl);
  html = injectHreflang(html, pageUrl);
  html = injectOgTags(html, meta.title, meta.description, pageUrl);
  html = injectBeforeHeadClose(html, injectedTags);
  const productList = productAnchorsHtml(products);
  const productBlock = productList
    ? `<h2>Popular products</h2><ul style="list-style:none;padding:0;columns:2">${productList}</ul>`
    : '';
  const hubNav = `<div style="font-family:sans-serif;max-width:900px;margin:0 auto;padding:20px">${buildShopDepartmentLinkHtml()}${buildNycHubLinkHtml()}${productBlock}</div>`;
  if (html.includes('<div id="root"></div>')) {
    html = html.replace('<div id="root"></div>', () => `<div id="root">${hubNav}</div>`);
  }
  return html;
};

const buildProductListHtml = async (template: string): Promise<string> => {
  const canonicalUrl = `${BASE}/products`;
  const products = await fetchCollectionProducts({ limit: 80 });
  const productLinks = productAnchorsHtml(products);

  const bodyContent = `
<div style="font-family:sans-serif;max-width:900px;margin:0 auto;padding:20px">
  <h1>Pet food & supplies – Ships nationwide</h1>
  <p>Browse 10,000+ foods, treats, and supplies for dogs, cats, birds, fish, reptiles, and small animals.
     Free shipping on orders $49+. Nationwide delivery in 2-5 business days. Same-day delivery in NYC on locally stocked items.</p>
  ${productLinks
    ? `<ul style="list-style:none;padding:0;columns:2">${productLinks}</ul>`
    : '<p>Browse the catalog on Petshiwu.</p>'}
  <p><a href="${BASE}">← Back to Petshiwu</a> · <a href="${BASE}/dog">Dog</a> · <a href="${BASE}/cat">Cat</a></p>
</div>`;

  const meta = STATIC_PAGES['/products'];
  let html = prepareNonHomeTemplate(template);
  html = injectTitle(html, meta.title);
  html = injectDescription(html, meta.description);
  html = injectCanonical(html, canonicalUrl);
  html = injectHreflang(html, canonicalUrl);
  html = injectOgTags(html, meta.title, meta.description, canonicalUrl);
  return replaceRootAndEnsureH1(html, bodyContent, 'Pet food & supplies – Ships nationwide');
};

export type EducationHubItem = {
  title: string;
  slug: string;
  excerpt?: string;
};

/** First-wave HTML for /learning and /care-guides so Google can follow article links. */
export const buildEducationHubHtml = (
  template: string,
  options: {
    path: '/learning' | '/care-guides';
    heading: string;
    intro: string;
    items: EducationHubItem[];
  }
): string => {
  const canonicalUrl = `${BASE}${options.path}`;
  const meta = STATIC_PAGES[options.path] ?? {
    title: options.heading,
    description: options.intro,
  };
  const itemLinks = options.items
    .filter((item) => item.slug && item.title)
    .map((item) => {
      const url = `${BASE}${options.path}/${esc(item.slug)}`;
      const excerpt = item.excerpt ? ` — ${esc(truncate(stripTags(String(item.excerpt)), 110))}` : '';
      return `<li><a href="${url}">${esc(item.title)}</a>${excerpt}</li>`;
    })
    .join('\n');

  const collectionSchema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: meta.title,
    description: meta.description,
    url: canonicalUrl,
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: options.items.slice(0, 60).map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${BASE}${options.path}/${item.slug}`,
        name: item.title,
      })),
    },
  };

  const bodyContent = `
<div style="font-family:sans-serif;max-width:900px;margin:0 auto;padding:20px">
  <h1>${esc(options.heading)}</h1>
  <p>${esc(options.intro)}</p>
  <ul style="list-style:none;padding:0;line-height:1.8">
    ${itemLinks}
  </ul>
  <p><a href="${BASE}">← Back to Petshiwu</a></p>
</div>`;

  let html = prepareNonHomeTemplate(template);
  html = injectTitle(html, meta.title);
  html = injectDescription(html, meta.description);
  html = injectCanonical(html, canonicalUrl);
  html = injectHreflang(html, canonicalUrl);
  html = injectOgTags(html, meta.title, meta.description, canonicalUrl);
  html = injectBeforeHeadClose(html, `<script type="application/ld+json">${JSON.stringify(collectionSchema)}</script>`);
  return replaceRootAndEnsureH1(html, bodyContent, options.heading);
};

const fetchLearningHubItems = async (): Promise<EducationHubItem[]> => {
  const featuredRank = new Map<string, number>(FEATURED_LEARNING_SLUGS.map((slug, index) => [slug, index]));
  const staticItems: EducationHubItem[] = Object.values(STATIC_LEARNING_PAGES)
    .map((page) => ({
      title: page.title,
      slug: page.slug,
      excerpt: page.description,
    }))
    .sort((a, b) => {
      const aRank = featuredRank.has(a.slug) ? featuredRank.get(a.slug)! : 1000;
      const bRank = featuredRank.has(b.slug) ? featuredRank.get(b.slug)! : 1000;
      return aRank - bRank;
    });
  const blogs = await Blog.find({ isPublished: true })
    .select('title slug excerpt')
    .sort({ publishedAt: -1 })
    .limit(80)
    .lean();
  const featured = new Set<string>(FEATURED_LEARNING_SLUGS);
  const cmsItems = (blogs as EducationHubItem[]).filter(
    (blog) =>
      blog.slug &&
      !BLOG_REDIRECTS[blog.slug] &&
      !isStaticLearningSlug(blog.slug) &&
      featured.has(blog.slug)
  );
  return [...staticItems, ...cmsItems].slice(0, 160);
};

const fetchCareGuideHubItems = async (): Promise<EducationHubItem[]> => {
  const guides = await CareGuide.find({ isPublished: true })
    .select('title slug excerpt')
    .sort({ publishedAt: -1 })
    .limit(80)
    .lean();
  return guides as EducationHubItem[];
};

export const buildStaticLearningHtml = (template: string, slug: string): string => {
  const page = STATIC_LEARNING_PAGES[slug];
  if (!page) return template;
  return buildBlogHtml(template, {
    title: page.title,
    slug: page.slug,
    content: page.html,
    excerpt: page.description,
    metaDescription: page.description,
    featuredImage: page.featuredImage,
    publishedAt: page.publishedAt,
    author: { name: LEARNING_AUTHOR },
  });
};

/** Pet-type filter for SEO landings — matches frontend/src/pages/seo/*.tsx. */
export const landingTaxonomyForPath = (pathname: string): { petType?: string } => {
  const path = pathname.split('?')[0].replace(/\/$/, '') || '/';
  const byPath: Record<string, { petType?: string }> = {
    '/best-dog-food-sensitive-stomach-diarrhea': { petType: 'dog' },
    '/high-protein-dog-food-picky-eaters': { petType: 'dog' },
    '/durable-dog-toys-aggressive-chewers': { petType: 'dog' },
    '/dog-food-delivery-nyc': { petType: 'dog' },
    '/dog-food-delivery-boston': { petType: 'dog' },
    '/organic-dog-food-boston': { petType: 'dog' },
    '/prescription-pet-food-boston': { petType: 'dog' },
    '/raw-dog-food-nyc': { petType: 'dog' },
    '/luxury-pet-accessories-nyc': { petType: 'dog' },
    '/affordable-pet-food-nyc': { petType: 'dog' },
    '/cat-food-delivery-nyc': { petType: 'cat' },
    '/cat-food-delivery-boston': { petType: 'cat' },
    '/cat-litter-delivery-boston': { petType: 'cat' },
    '/organic-cat-food-nyc': { petType: 'cat' },
  };
  return byPath[path] ?? {};
};

export type SeoLandingProduct = {
  name?: string;
  slug?: string;
  brand?: string;
  basePrice?: number;
  /** Needed so anchors can fall back to a variant price when basePrice is 0. */
  variants?: Array<{ price?: number }>;
  petType?: string;
  description?: string;
  category?: { slug?: string; name?: string } | null;
};

/**
 * First-wave HTML for NYC SEO landings. Googlebot previously saw title/H1 only
 * (empty Recommended Products). Inject real in-stock product links + ItemList.
 */
export const buildSeoLandingHtmlFromProducts = (
  template: string,
  pathname: string,
  products: SeoLandingProduct[]
): string => {
  const cleanPath = pathname.split('?')[0].replace(/\/$/, '') || '/';
  const canonicalUrl = `${BASE}${cleanPath}`;
  const meta = STATIC_PAGES[cleanPath] ?? {
    title: isBostonLandingPath(cleanPath)
      ? 'Pet Supplies Delivery Boston | Petshiwu'
      : 'Pet Supplies Delivery NYC | Petshiwu',
    description: isBostonLandingPath(cleanPath)
      ? 'Pet supplies shipped to Boston in 2–5 business days. Free shipping on orders $49+.'
      : 'Same-day pet supplies delivery in NYC. Free shipping on orders $49+.',
  };
  const h1 = meta.title.replace(/\s*\|\s*Petshiwu\s*$/i, '').trim();

  const items = products.filter((p) => canonicalProductHref(p) && p.name);
  const productLinks = productAnchorsHtml(items);
  const itemListSchema = productItemListSchema(h1, items);

  const hubShopHtml = isNycShoppableHub(cleanPath)
    ? `${buildNycHubShopHtml()}${buildNycHubLinkHtml(cleanPath)}`
    : isBostonShoppableHub(cleanPath)
      ? `${buildBostonHubShopHtml()}${buildBostonHubLinkHtml(cleanPath)}`
      : isBostonLandingPath(cleanPath)
        ? buildBostonHubLinkHtml(cleanPath)
        : '';

  const emptyCatalogCopy = isBostonLandingPath(cleanPath)
    ? 'Browse our catalog for pet delivery to Greater Boston.'
    : 'Browse our catalog for same-day NYC pet delivery.';

  const bodyContent = `
<div style="font-family:sans-serif;max-width:900px;margin:0 auto;padding:20px">
  <p>${esc(meta.description)}</p>
  ${hubShopHtml}
  <h2>Recommended Products</h2>
  ${items.length > 0
    ? `<ul style="list-style:none;padding:0;columns:2">\n    ${productLinks}\n  </ul>`
    : `<p>${emptyCatalogCopy}</p>`}
  <p><a href="${BASE}/products">Browse all products</a></p>
</div>`;

  let html = prepareNonHomeTemplate(template);
  html = injectTitle(html, meta.title);
  html = injectDescription(html, meta.description);
  html = injectCanonical(html, canonicalUrl);
  html = injectHreflang(html, canonicalUrl);
  html = injectOgTags(html, meta.title, meta.description, canonicalUrl);
  if (items.length > 0) {
    html = injectBeforeHeadClose(
      html,
      `<script type="application/ld+json">${JSON.stringify(itemListSchema)}</script>`
    );
  }
  return replaceRootAndEnsureH1(html, bodyContent, h1);
};

const fetchSeoLandingProducts = async (pathname: string): Promise<SeoLandingProduct[]> => {
  const { petType } = landingTaxonomyForPath(pathname);
  const query: Record<string, unknown> = { isActive: true, inStock: true };
  if (petType) query.petType = petType;
  return withTimeout(
    Product.find(query)
      .select('name slug basePrice variants.price brand petType description category')
      .populate({ path: 'category', select: 'name slug' })
      .sort({ averageRating: -1, createdAt: -1 })
      .limit(20)
      .lean()
      .exec()
  ) as Promise<SeoLandingProduct[]>;
};

const fetchBrandProducts = async (brandQuery: string): Promise<SeoLandingProduct[]> => {
  return withTimeout(
    Product.find({ isActive: true, inStock: true, ...brandMatchQuery(brandQuery) })
      .select('name slug basePrice variants.price brand petType description category')
      .populate({ path: 'category', select: 'name slug' })
      .sort({ averageRating: -1, createdAt: -1 })
      .limit(20)
      .lean()
      .exec()
  ) as Promise<SeoLandingProduct[]>;
};

/** First-wave HTML for allowlisted /brand and /brand/:slug collection pages. */
export const buildBrandCollectionHtml = (
  template: string,
  pathname: string,
  products: SeoLandingProduct[] = []
): string => {
  const cleanPath = pathname.split('?')[0].replace(/\/$/, '') || '/';
  const brand = shopBrandForPath(cleanPath);
  const canonicalUrl = `${BASE}${cleanPath}`;
  const meta = brand
    ? { title: brand.title, description: brand.description, h1: brand.h1, intro: brand.intro }
    : {
        title: BRAND_INDEX_META.title,
        description: BRAND_INDEX_META.description,
        h1: BRAND_INDEX_META.h1,
        intro: BRAND_INDEX_META.intro,
      };

  const items = products.filter((p) => canonicalProductHref(p) && p.name);
  const productLinks = productAnchorsHtml(items);

  const related = (brand?.relatedSlugs || [])
    .map((slug) => getShopBrand(slug))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const relatedHtml = related.length
    ? `<h2>Related brands</h2>
  <ul>${related.map((item) => `<li><a href="${BASE}/brand/${item.slug}">${esc(item.name)}</a></li>`).join('\n')}</ul>`
    : '';

  const brandDirectory = SHOP_BRANDS.map(
    (item) => `<li><a href="${BASE}/brand/${item.slug}">${esc(item.name)}</a></li>`
  ).join('\n');

  const itemListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: meta.h1,
    numberOfItems: brand ? items.length : SHOP_BRANDS.length,
    itemListElement: brand
      ? items.map((p, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          url: canonicalProductHref(p),
          name: p.name,
        }))
      : SHOP_BRANDS.map((item, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          url: `${BASE}/brand/${item.slug}`,
          name: item.name,
        })),
  };

  const productsBlock = brand
    ? `<h2>In stock now</h2>
  ${items.length > 0
    ? `<ul style="list-style:none;padding:0;columns:2">\n    ${productLinks}\n  </ul>`
    : '<p>Browse our catalog for this brand.</p>'}`
    : `<h2>Shop by brand</h2>
  <ul style="list-style:none;padding:0;columns:2">
    ${brandDirectory}
  </ul>`;

  const bodyContent = `
<div style="font-family:sans-serif;max-width:900px;margin:0 auto;padding:20px">
  <p>${esc(meta.intro)}</p>
  ${productsBlock}
  ${relatedHtml}
  <p>In stock. Free shipping on orders $49+. Nationwide delivery in 2-5 business days.</p>
  <p><a href="${BASE}/brand">All brands</a> · <a href="${BASE}/products">Browse all products</a></p>
</div>`;

  let html = prepareNonHomeTemplate(template);
  html = injectTitle(html, meta.title);
  html = injectDescription(html, meta.description);
  html = injectCanonical(html, canonicalUrl);
  html = injectHreflang(html, canonicalUrl);
  html = injectOgTags(html, meta.title, meta.description, canonicalUrl);
  html = injectBeforeHeadClose(
    html,
    `<script type="application/ld+json">${JSON.stringify(itemListSchema)}</script>`
  );
  return replaceRootAndEnsureH1(html, bodyContent, meta.h1);
};

/**
 * List of URL paths that are valid SPA routes — used to detect unknown URLs
 * (soft 404 candidates) and return real 404 status instead of generic shell.
 * Keep in sync with frontend/src/App.tsx routes.
 */
const VALID_SPA_PATHS = new Set([
  '/', '/products', '/other-animals', '/cart', '/checkout', '/pay', '/login', '/register',
  '/verify-email', '/resend-verification', '/forgot-password', '/reset-password',
  '/profile', '/orders', '/track-order', '/donate', '/favorites', '/compare',
  '/returns', '/return-policy', '/addresses', '/stock-alerts', '/search',
  '/learning', '/care-guides', '/faq', '/symptom-checker', '/about', '/press',
  '/our-promise', '/for-pet-parents', '/from-queens', '/editorial-standards',
  '/contact', '/403', '/404', '/privacy', '/privacy-policy', '/terms',
  '/terms-of-service', '/shipping', '/shipping-policy', '/delivery-zips', '/accessibility',
  '/shop', '/deals', '/sell-with-us', '/vendors', '/partners', '/investors',
  '/innovation', '/tech', '/neural', '/scan', '/brand',
]);

/**
 * Returns true if the URL path matches a known SPA route pattern OR a static page
 * in STATIC_PAGES. Used by the botRenderer to decide whether to return real 404
 * for unknown URLs (soft 404 fix — GSC reported 843 URLs as soft 404).
 */
const isKnownRoute = (pathname: string): boolean => {
  const cleanPath = pathname.split('?')[0].replace(/\/$/, '') || '/';
  if (VALID_SPA_PATHS.has(cleanPath)) return true;
  if (STATIC_PAGES[cleanPath]) return true;
  // Known patterns: /learning/:slug, /care-guides/:slug, /category/:slug,
  // /products/:slug, /blog/:slug (legacy redirect target), /:petType (with valid pet type)
  const segments = cleanPath.replace(/^\//, '').split('/').filter(Boolean);
  if (segments.length === 0) return true; // homepage
  if (segments.length === 1) {
    // single segment routes like /dog, /cat (pet types)
    const petTypes = new Set(['dog', 'cat', 'bird', 'fish', 'reptile', 'small-pet', 'small-animal', 'other-animals']);
    if (petTypes.has(segments[0])) return true;
    // Canonical neighborhood×category pages use the shared registry.
    // Historical bot-only paths are intentionally unknown and return 404/noindex.
    if (NEIGHBORHOOD_PAGE_REGISTRY.has(segments[0])) return true;
    return false;
  }
  if (segments.length === 2) {
    // /learning/:slug, /care-guides/:slug, /category/:slug, /products/:slug
    const validPrefixes = ['learning', 'care-guides', 'category', 'products', 'blog', 'brand'];
    if (validPrefixes.includes(segments[0])) {
      if (segments[0] === 'brand') return isShopBrandSlug(segments[1]);
      return true;
    }
    // /:petType/:category — e.g. /dog/food
    const petTypes = new Set(['dog', 'cat', 'bird', 'fish', 'reptile', 'small-pet', 'small-animal', 'other-animals']);
    if (petTypes.has(segments[0])) return true;
    return false;
  }
  // 3+ segments — assume /:petType/:category/:slug (product URL)
  return true;
};

const applyRobotsMeta = (html: string, content: string): string => {
  const ensureMeta = (source: string, name: string): string => {
    const tag = `<meta name="${name}" content="${content}" />`;
    const pattern = new RegExp(`<meta\\b[^>]*\\bname=["']${name}["'][^>]*>`, 'gi');
    if (pattern.test(source)) {
      pattern.lastIndex = 0;
      return source.replace(pattern, () => tag);
    }
    return source.replace(/<\/head>/i, () => `${tag}\n</head>`);
  };

  return ensureMeta(ensureMeta(html, 'robots'), 'googlebot');
};

/**
 * Build a real 404 HTML response with noindex. Used for unknown URLs so Google
 * can properly remove them from the index (instead of treating them as soft 404).
 * Strips homepage shell + global store schema so a missing route never looks like /.
 */
export const build404Html = (template: string): string => {
  const title = 'Page Not Found | Petshiwu';
  const description =
    'The page you are looking for could not be found. Browse our pet supplies or return home.';
  const body = `<main>
  <h1>Page not found</h1>
  <p>Sorry — that page does not exist on Petshiwu.</p>
  <p><a href="${BASE}/">Back to home</a> · <a href="${BASE}/products">Browse products</a> · <a href="${BASE}/contact">Contact support</a></p>
</main>`;
  let html = prepareNonHomeTemplate(template);
  html = injectTitle(html, title);
  html = injectDescription(html, description);
  html = applyRobotsMeta(html, 'noindex, nofollow, noarchive');
  html = html.replace(/<link[^>]+rel=["']canonical["'][^>]*>\s*/gi, '');
  return replaceRootAndEnsureH1(html, body, 'Page not found');
};

export const createBotRenderer = (distPath: string) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // Only intercept GET requests for HTML pages
    if (req.method !== 'GET') return next();
    if (req.path.startsWith('/api')) return next();

    const ua = req.headers['user-agent'] ?? '';
    const bot = isBot(ua);

    const template = getIndexHtml(distPath);
    if (!template) return next();

    const page = matchRoute(req.path);
    const routeClassification = classifyRoute(req.path);

    try {
      let html: string | null = null;
      const reqPathClean = (req.path.split('?')[0] || '/').replace(/\/$/, '') || '/';
      if (reqPathClean === '/return-policy') {
        html = buildReturnPolicyHtml(template);
      }

      // Consolidate ALL product URL variants to the single canonical path
      // /{petType}/{immediateCategory}/{slug}. This covers the legacy /products/{slug}
      // form and nested full-hierarchy paths like /cat/food--treats/wet-food/{slug}.
      // Runs for every user agent (not just bots): Google still 200s these URLs and
      // reports "Duplicate without user-selected canonical" when we only hint via
      // <link rel="canonical">.
      let resolvedProduct: Awaited<ReturnType<typeof fetchProduct>> | null = null;
      if (page?.type === 'product') {
        const isLegacyProductPath = req.path.startsWith('/products/');
        try {
          resolvedProduct = await fetchProduct(page.slug);
          if (resolvedProduct) {
            const redirectTo = productRedirectTarget(req.path, resolvedProduct);
            if (redirectTo) {
              res.redirect(301, redirectTo);
              return;
            }
          } else if (isLegacyProductPath) {
            // No live product matched. Fall back to the retired-URL map so a
            // still-ranked dead product in an aisle we sell lands on a real
            // aisle instead of a dead end (see backend/src/seo/retiredUrlMap.ts).
            const retired = RETIRED_URL_301[req.path.replace(/\/+$/, '') || '/'];
            if (retired) {
              res.setHeader('Cache-Control', 'public, max-age=3600');
              res.redirect(301, retired);
              return;
            }
            res.status(404);
            res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.send(build404Html(template));
            return;
          }
        } catch (err) {
          logger.warn(
            'Product canonical redirect lookup failed:',
            err instanceof Error ? err.message : err
          );
        }
      }

      // Consolidate category query variants such as /category/food?petType=dog.
      if (page?.type === 'category' && req.path.startsWith('/category/') && typeof req.query.petType === 'string') {
        const requestedPetType = req.query.petType.trim();
        if (/^(dog|cat|bird|fish|reptile|small-pet|small-animal)$/.test(requestedPetType)) {
          res.redirect(301, `/${requestedPetType}/${page.slug}`);
          return;
        }
      }

      // 301 neighborhood copies and other classifier redirects before rendering HTML.
      if (routeClassification.status === 'redirect' && routeClassification.redirectTo) {
        res.redirect(301, routeClassification.redirectTo);
        return;
      }

      // Hard route-classifier failures must win over the permissive SPA pattern
      // fallback below. This prevents malformed encoded product paths from becoming
      // 200 noindex shells merely because they have three URL segments.
      if (routeClassification.status === 'notFound' || !isKnownRoute(req.path)) {
        // Retired-product rescue. When the catalog rebuild removes a product, the old
        // URL 404s but Google keeps ranking it: 233 of the top 500 ranked pages were
        // 404s at positions 1.3-2.9 (4,946 impressions / 269 clicks a month landing on
        // a dead end). If the slug is a known legacy alias of a live product, 301 to
        // it instead of 404ing. Only reached on a URL that would have 404'd anyway,
        // so no serving page pays this lookup.
        try {
          const rescue = await resolveLegacyRedirect(req.path);
          if (rescue) {
            res.setHeader('Cache-Control', 'public, max-age=3600');
            res.redirect(301, rescue);
            return;
          }
        } catch (err) {
          logger.warn('[botRenderer] legacy slug rescue failed:', err instanceof Error ? err.message : err);
        }
        const notFoundHtml = build404Html(template);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(404);
        res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        if (bot) res.setHeader('X-Bot-Rendered', '404');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.send(notFoundHtml);
        return;
      }

      // Decision-gated retired-URL map. These are retired products in aisles we
      // STILL sell (verified live + in-sitemap inventory-backed targets), so a 301
      // is a genuine move, not a soft-404. Handled before any DB enrichment: the
      // path is dead by construction, so nothing that 200s ever pays this lookup.
      // Paths NOT in the map keep whatever behaviour they already had.
      {
        const mapped = RETIRED_URL_301[req.path.replace(/\/+$/, '') || '/'];
        if (mapped) {
          res.setHeader('Cache-Control', 'public, max-age=3600');
          res.redirect(301, mapped);
          return;
        }
      }

      // DB-backed page enrichment. Product pages must include a visible price and
      // Offer schema for every user agent — Merchant Center crawls as Chrome, not
      // Googlebot, and reports "Missing product price" on the SPA shell.
      let notFound = false;

      // Lightweight existence check for ALL requests — fixes cloaking pattern where
      // non-existent blog/care-guide/product URLs return 200 + index,follow to users
      // but 404 to bots. .exists() is a fast boolean query, not a full document fetch.
      if (page?.type === 'blog') {
        const exists = await Blog.exists({ slug: page.slug, isPublished: true });
        if (!exists) notFound = true;
      } else if (page?.type === 'static-learning') {
        notFound = !isStaticLearningSlug(page.slug);
      } else if (page?.type === 'care-guide') {
        const exists = await CareGuide.exists({ slug: page.slug, isPublished: true });
        if (!exists) notFound = true;
      } else if (page?.type === 'product') {
        if (!resolvedProduct) {
          const exists = await Product.exists({ slug: page.slug, isActive: true });
          if (!exists) notFound = true;
        }
      }

      // Enrich matched/indexable routes for every UA. Do not leave browsers on the
      // homepage shell with a Premium Pet Food fallback title. Noindex thin pages
      // still get real body HTML; robots meta is applied after render.
      const enrichHtml =
        !hasQueryString(req) &&
        (routeClassification.indexable || Boolean(page));

      if (enrichHtml) {
        if (page?.type === 'product') {
          const product = resolvedProduct ?? (await fetchProduct(page.slug));
          if (product) {
            html = buildProductHtml(template, product, page.slug);
          } else {
            // URL had 3+ segments but no product matched — likely a nested category URL
            // e.g. /dog/food--treats/puppy-food where "puppy-food" is a category slug
            const petTypeFromPath = req.path.split('/').filter(Boolean)[0] ?? '';
            const category = await fetchCategory(page.slug, petTypeFromPath);
            if (category) {
              // petType derived from the first URL segment; actual path as canonical
              let nestedProducts: any[] = [];
              try {
                nestedProducts = await fetchCollectionProducts({
                  petType: petTypeFromPath,
                  categoryId: category._id,
                  limit: 40,
                });
              } catch (err) {
                logger.warn(
                  'Nested category product fetch failed:',
                  err instanceof Error ? err.message : err
                );
              }
              html = buildCategoryHtml(template, category, petTypeFromPath, req.path, nestedProducts);
            } else {
              notFound = true;
            }
          }
        } else if (page?.type === 'blog') {
          const blog = await fetchBlog(page.slug);
          if (blog) {
            html = buildBlogHtml(template, blog);
          } else {
            notFound = true;
          }
        } else if (page?.type === 'static-learning') {
          html = buildStaticLearningHtml(template, page.slug);
        } else if (page?.type === 'care-guide') {
          const guide = await fetchCareGuide(page.slug);
          if (guide) {
            html = buildCareGuideHtml(template, guide);
          } else {
            notFound = true;
          }
        } else if (page?.type === 'category') {
          const category = await fetchCategory(page.slug, (page as any).petType);
          if (category) {
            let categoryProducts: any[] = [];
            try {
              categoryProducts = await fetchCollectionProducts({
                petType: (page as any).petType,
                categoryId: category._id,
                limit: 40,
              });
            } catch (err) {
              logger.warn(
                'Category product fetch failed:',
                err instanceof Error ? err.message : err
              );
            }
            html = buildCategoryHtml(
              template,
              category,
              (page as any).petType,
              req.path,
              categoryProducts
            );
          }
        } else if (PET_HUB_PATHS.has(reqPathClean)) {
          try {
            const petType = reqPathClean.slice(1);
            const [petProducts, petCategories] = await Promise.all([
              fetchCollectionProducts({ petType, limit: 40 }),
              fetchPetTypeCategories(petType),
            ]);
            html = buildPetTypeCollectionHtml(template, reqPathClean, petProducts, petCategories);
          } catch (err) {
            logger.warn(
              'Pet type collection fetch failed:',
              err instanceof Error ? err.message : err
            );
          }
        } else if (page?.type === 'neighborhood') {
          html = buildNeighborhoodHtml(
            template,
            page.slug,
            page.categorySlug,
            page.neighborhoodName,
            page.borough,
            page.nearbyAreas,
          );
        } else if (req.path === '/' || req.path === '') {
          let homeProducts: any[] = [];
          try {
            homeProducts = await fetchCollectionProducts({ limit: 24 });
          } catch (err) {
            logger.warn(
              'Homepage product fetch failed:',
              err instanceof Error ? err.message : err
            );
          }
          html = buildHomepageHtml(template, homeProducts);
        } else if (req.path === '/products' || req.path === '/products/') {
          // SSR product listing for Google — inject real product links
          html = await buildProductListHtml(template);
        } else if (reqPathClean === '/learning') {
          try {
            const items = await fetchLearningHubItems();
            html = buildEducationHubHtml(template, {
              path: '/learning',
              heading: 'Pet Care Blog, Guides & Tips',
              intro:
                "Expert pet care guides, nutrition tips, and training advice for dogs, cats, birds, fish, and reptiles from the Petshiwu team.",
              items,
            });
          } catch (err) {
            logger.warn(
              'Learning hub article fetch failed:',
              err instanceof Error ? err.message : err
            );
          }
        } else if (reqPathClean === '/care-guides') {
          try {
            const items = await fetchCareGuideHubItems();
            html = buildEducationHubHtml(template, {
              path: '/care-guides',
              heading: 'Pet Care Guides',
              intro:
                'Comprehensive pet care guides for dogs, cats, birds, fish, reptiles, and small animals.',
              items,
            });
          } catch (err) {
            logger.warn(
              'Care-guide hub fetch failed:',
              err instanceof Error ? err.message : err
            );
          }
        } else if (INDEXABLE_LANDING_PATHS.has(reqPathClean)) {
          try {
            const landingProducts = await fetchSeoLandingProducts(reqPathClean);
            html = buildSeoLandingHtmlFromProducts(template, reqPathClean, landingProducts);
          } catch (err) {
            logger.warn(
              'SEO landing product fetch failed:',
              err instanceof Error ? err.message : err
            );
          }
        } else if (reqPathClean === '/brand') {
          html = buildBrandCollectionHtml(template, reqPathClean);
        } else if (shopBrandForPath(reqPathClean)) {
          try {
            const brand = shopBrandForPath(reqPathClean)!;
            const brandProducts = await fetchBrandProducts(brand.query);
            html = buildBrandCollectionHtml(template, reqPathClean, brandProducts);
          } catch (err) {
            logger.warn(
              'Brand collection product fetch failed:',
              err instanceof Error ? err.message : err
            );
          }
        }
      }

      // Serve ALL requests (bot or not) with page-specific canonical + title + description.
      // This fixes "all pages same canonical / same title / same meta description" for
      // non-bot auditing tools and regular browsers alike.
      if (!html) {
        html = buildGenericPageHtml(template, req.path, req.originalUrl, res);
      }
      if (!routeClassification.indexable) {
        html = applyRobotsMeta(html, 'noindex, nofollow, noarchive');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      }

      // Soft 404 fix: return a clean 404 document when a DB-backed page was
      // expected but not found. Do not send the generic shell with a self-canonical.
      if (notFound) {
        // Retired-product rescue. A catalog rebuild removes an old product, the URL
        // 404s, but Google keeps ranking it — 233 of the top 500 ranked pages were
        // 404s at positions 1.3-2.9 (4,946 impressions / 269 clicks a month landing
        // on a dead end). If the slug is a known legacy alias of a live product,
        // 301 to that product instead of serving a 404.
        try {
          const rescue = await resolveLegacyRedirect(req.path);
          if (rescue) {
            res.setHeader('Cache-Control', 'public, max-age=3600');
            res.redirect(301, rescue);
            return;
          }
        } catch (err) {
          logger.warn('[botRenderer] legacy slug rescue failed:',
            err instanceof Error ? err.message : err);
        }
        res.status(404);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        if (bot) res.setHeader('X-Bot-Rendered', '404');
        res.send(build404Html(template));
        return;
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      if (bot) {
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.setHeader('X-Bot-Rendered', '1');
      } else {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      // FIX: Set X-Robots-Tag in the response right before send() so it's preserved
      // even if Cloudflare caches the response at the edge. The middleware in
      // server.ts also sets this, but moving it here ensures it's set per-route
      // at the point of response, not relying on middleware chain ordering.
      if (hasQueryString(req)) {
        html = applyRobotsMeta(html, 'noindex, follow, max-image-preview:large');
        res.setHeader('X-Robots-Tag', 'noindex, follow, max-image-preview:large');
      }
      res.send(html);
      return;
    } catch (err: any) {
      logger.warn(`[botRenderer] Error rendering ${req.path}:`, err?.message);
      if (res.headersSent) return next();
      res.status(503);
      res.setHeader('Retry-After', '30');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      if (bot) res.setHeader('X-Bot-Rendered', 'error');
      let errorHtml = build404Html(template);
      errorHtml = errorHtml.replace(/<script[^>]+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi, '');
      errorHtml = errorHtml.replace(/<title[^>]*>[^<]*<\/title>/i, '<title>Temporarily Unavailable | Petshiwu</title>');
      res.send(errorHtml);
      return;
    }
  };
};
