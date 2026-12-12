import { getNeighborhoodRoute, neighborhoodLandingPath } from './neighborhoodRegistry';
import { redirectedBlogHubPath } from './blogRedirects';
import { isStaticLearningSlug } from './staticLearningPages';
import { FEATURED_LEARNING_SLUGS } from './featuredLearning';
import { isShopBrandSlug, SHOP_BRAND_PATHS } from './shopBrands';
import { BOSTON_INDEXABLE_PATHS } from './bostonShopHub';

const FEATURED_LEARNING_SLUG_SET = new Set<string>(FEATURED_LEARNING_SLUGS);

export type RouteIndexingStatus = 'indexable' | 'noindex' | 'notFound' | 'redirect';

export type RouteClassification = {
  status: RouteIndexingStatus;
  indexable: boolean;
  canonicalPath: string;
  redirectTo?: string;
  routeType: string;
};

const PET_TYPES = new Set(['dog', 'cat', 'bird', 'fish', 'reptile', 'small-pet', 'small-animal', 'other-animals']);

// Real storefront pages with unique copy in App.tsx. These were previously
// noindexed by the doorway heuristic because the slug contains "food" / "nyc".
export const INDEXABLE_LANDING_PATHS = new Set([
  '/halloween',
  '/best-dog-food-sensitive-stomach-diarrhea',
  '/high-protein-dog-food-picky-eaters',
  '/durable-dog-toys-aggressive-chewers',
  '/pet-supplies-delivery-nyc',
  '/dog-food-delivery-nyc',
  '/cat-food-delivery-nyc',
  '/pet-store-queens-ny',
  '/online-pet-store-nyc',
  '/pet-supplies-near-me-nyc',
  '/affordable-pet-food-nyc',
  '/pet-food-delivery-nyc',
  '/raw-dog-food-nyc',
  '/organic-cat-food-nyc',
  '/luxury-pet-accessories-nyc',
  '/pet-supplies-queens-ny',
  '/pet-supplies-brooklyn-ny',
  '/pet-supplies-manhattan-ny',
  '/pet-supplies-bronx-ny',
  '/pet-supplies-staten-island-ny',
  '/pet-supplies-jackson-heights-ny',
  '/pet-supplies-williamsburg-brooklyn-ny',
  '/pet-supplies-park-slope-brooklyn-ny',
  '/pet-supplies-upper-west-side-nyc',
  '/pet-supplies-dumbo-brooklyn-ny',
  '/pet-supplies-long-island-city-queens-ny',
  '/pet-supplies-soho-nyc',
  '/pet-supplies-astoria-queens-ny',
  ...BOSTON_INDEXABLE_PATHS,
]);

const INDEXABLE_ROOT_PATHS = new Set([
  '/', '/products', '/learning', '/care-guides', '/about', '/faq',
  '/return-policy', '/donate', '/contact', '/shipping', '/other-animals',
  '/privacy', '/terms', '/accessibility', '/cookie-policy',
  '/fish-tanks', '/press', '/investors', '/sell-with-us', '/vendors', '/partners',
  '/innovation', '/our-promise', '/for-pet-parents', '/from-queens',
  '/editorial-standards', '/delivery-zips', '/brand',
  ...INDEXABLE_LANDING_PATHS,
]);

/** Canonical shop URLs Google should fetch. Aliases (/shop, /privacy-policy) stay out. */
export const CRAWLABLE_STOREFRONT_PATHS: string[] = [
  '/',
  '/products',
  '/dog',
  '/cat',
  '/bird',
  '/fish',
  '/reptile',
  '/small-animal',
  '/other-animals',
  '/learning',
  '/care-guides',
  '/about',
  '/our-promise',
  '/for-pet-parents',
  '/from-queens',
  '/editorial-standards',
  '/delivery-zips',
  '/brand',
  ...SHOP_BRAND_PATHS.filter((pagePath) => pagePath !== '/brand'),
  '/learning/next-day-pet-delivery-within-50-miles-of-queens',
  '/faq',
  '/contact',
  '/press',
  '/return-policy',
  '/shipping',
  '/privacy',
  '/cookie-policy',
  '/terms',
  '/accessibility',
  '/donate',
  '/investors',
  '/sell-with-us',
  '/innovation',
  ...[...INDEXABLE_LANDING_PATHS].sort(),
];

export function canonicalPetSlug(slug: string): string {
  return slug === 'small-pet' ? 'small-animal' : slug;
}

const ALIAS_REDIRECTS: Record<string, string> = {
  '/privacy-policy': '/privacy',
  '/terms-of-service': '/terms',
  '/shipping-policy': '/shipping',
  '/shop': '/products',
};

const NOINDEX_ROOT_PATHS = new Set([
  '/search', '/checkout', '/cart', '/login', '/register', '/forgot-password',
  '/dashboard', '/driver', '/symptom-checker', '/deals', '/tech', '/scan', '/neural',
  '/returns',
]);

const normalizePath = (rawPath: string): string => {
  let pathname = rawPath.split('?')[0] || '/';
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    // Keep the raw path. Malformed escaping is rejected below.
  }
  if (!pathname.startsWith('/')) pathname = `/${pathname}`;
  if (pathname.length > 1) pathname = pathname.replace(/\/+$/, '');
  return pathname || '/';
};

const isDoorwayRoot = (pathname: string): boolean => {
  const segment = pathname.slice(1);
  if (!segment || segment.includes('/')) return false;
  return /(?:delivery|supplies|food|litter|treats|toys|medication|vet|grooming|sitter|trainer|adoption|apartment|parks|nyc|queens|brooklyn|manhattan|bronx|staten-island|near-me)/i.test(segment);
};

export const classifyRoute = (rawPath: string): RouteClassification => {
  const canonicalPath = normalizePath(rawPath);
  const hasQuery = rawPath.includes('?');
  const hasWhitespace = /\s/.test(rawPath);
  const segments = canonicalPath.split('/').filter(Boolean);

  if (hasWhitespace || /\s/.test(canonicalPath)) {
    return { status: 'notFound', indexable: false, canonicalPath, routeType: 'malformed' };
  }

  if (canonicalPath === '/blog' || canonicalPath === '/blog/') {
    return { status: 'redirect', indexable: false, canonicalPath: '/learning', redirectTo: '/learning', routeType: 'legacy-blog' };
  }

  if (segments[0] === 'blog' && segments.length === 2 && segments[1]) {
    return {
      status: 'redirect',
      indexable: false,
      canonicalPath: `/learning/${segments[1]}`,
      redirectTo: `/learning/${segments[1]}`,
      routeType: 'legacy-blog',
    };
  }

  if (hasQuery) {
    return { status: 'noindex', indexable: false, canonicalPath, routeType: 'query-variant' };
  }

  if (canonicalPath === '/pay') {
    return {
      status: 'redirect',
      indexable: false,
      canonicalPath: '/checkout',
      redirectTo: '/checkout',
      routeType: 'legacy-pay',
    };
  }

  if (ALIAS_REDIRECTS[canonicalPath]) {
    const redirectTo = ALIAS_REDIRECTS[canonicalPath];
    return {
      status: 'redirect',
      indexable: false,
      canonicalPath: redirectTo,
      redirectTo,
      routeType: 'alias-redirect',
    };
  }

  if (INDEXABLE_LANDING_PATHS.has(canonicalPath)) {
    return { status: 'indexable', indexable: true, canonicalPath, routeType: 'landing' };
  }

  if (segments[0] === 'brand' && segments.length === 1) {
    return { status: 'indexable', indexable: true, canonicalPath, routeType: 'brand-index' };
  }

  if (segments[0] === 'brand') {
    if (segments.length === 2 && isShopBrandSlug(segments[1])) {
      return { status: 'indexable', indexable: true, canonicalPath, routeType: 'brand' };
    }
    return { status: 'notFound', indexable: false, canonicalPath, routeType: 'unknown-brand' };
  }

  if (INDEXABLE_ROOT_PATHS.has(canonicalPath)) {
    return { status: 'indexable', indexable: true, canonicalPath, routeType: canonicalPath === '/' ? 'home' : 'static' };
  }

  if (NOINDEX_ROOT_PATHS.has(canonicalPath)) {
    return { status: 'noindex', indexable: false, canonicalPath, routeType: 'utility' };
  }

  // 1,400 thin neighborhood×category copies. 301 to the real city landing.
  const neighborhood = getNeighborhoodRoute(canonicalPath);
  if (neighborhood) {
    const redirectTo = neighborhoodLandingPath(neighborhood.categorySlug);
    return {
      status: 'redirect',
      indexable: false,
      canonicalPath: redirectTo,
      redirectTo,
      routeType: 'neighborhood-redirect',
    };
  }

  if (isDoorwayRoot(canonicalPath)) {
    return { status: 'noindex', indexable: false, canonicalPath, routeType: 'doorway' };
  }

  // Learning articles: keep curated static guides + featured CMS posts indexable.
  // Mass CMS/geo keyword copies stay crawlable only as noindex until rewritten.
  if (segments[0] === 'learning' && segments.length === 2 && segments[1]) {
    const hubPath = redirectedBlogHubPath(segments[1]);
    if (hubPath) {
      return {
        status: 'redirect',
        indexable: false,
        canonicalPath: hubPath,
        redirectTo: hubPath,
        routeType: 'blog-redirect',
      };
    }
    if (isStaticLearningSlug(segments[1])) {
      return {
        status: 'indexable',
        indexable: true,
        canonicalPath,
        routeType: 'static-learning',
      };
    }
    if (FEATURED_LEARNING_SLUG_SET.has(segments[1])) {
      return {
        status: 'indexable',
        indexable: true,
        canonicalPath,
        routeType: 'learning',
      };
    }
    return {
      status: 'noindex',
      indexable: false,
      canonicalPath,
      routeType: 'learning',
    };
  }

  if (segments[0] === 'care-guides' && segments.length === 2 && segments[1]) {
    return { status: 'indexable', indexable: true, canonicalPath, routeType: 'care-guide' };
  }

  if (segments[0] === 'category' && segments.length === 2 && segments[1]) {
    return { status: 'indexable', indexable: true, canonicalPath, routeType: 'category' };
  }

  if (segments.length === 1 && PET_TYPES.has(segments[0])) {
    return { status: 'indexable', indexable: true, canonicalPath, routeType: 'pet-type' };
  }

  if (segments[0] === 'products' && segments.length === 2 && segments[1]) {
    return { status: 'noindex', indexable: false, canonicalPath, routeType: 'legacy-product' };
  }

  if (segments.length === 2 && PET_TYPES.has(segments[0]) && segments[1]) {
    return { status: 'indexable', indexable: true, canonicalPath, routeType: 'category' };
  }

  if (segments.length === 3 && PET_TYPES.has(segments[0]) && segments[1] && segments[2]) {
    return { status: 'indexable', indexable: true, canonicalPath, routeType: 'product' };
  }

  // Legacy nested hierarchy URLs Google still has:
  // /cat/food--treats/wet-food/{slug} and /fish/a/b/c/{slug}.
  // 301 to /{pet}/{immediateCategory}/{slug} so they stop being
  // "Duplicate without user-selected canonical".
  if (segments.length >= 4 && PET_TYPES.has(segments[0])) {
    const pet = canonicalPetSlug(segments[0]);
    const categorySlug = segments[segments.length - 2];
    const productSlug = segments[segments.length - 1];
    if (categorySlug && productSlug) {
      const redirectTo = `/${pet}/${categorySlug}/${productSlug}`;
      if (redirectTo !== canonicalPath) {
        return {
          status: 'redirect',
          indexable: false,
          canonicalPath: redirectTo,
          redirectTo,
          routeType: 'nested-product',
        };
      }
    }
  }

  return { status: 'noindex', indexable: false, canonicalPath, routeType: 'unknown' };
};

export const isIndexableRoute = (path: string): boolean => classifyRoute(path).indexable;
