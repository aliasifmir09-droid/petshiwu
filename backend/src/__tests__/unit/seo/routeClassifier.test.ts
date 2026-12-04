import fs from 'fs';
import path from 'path';
import {
  canonicalPetSlug,
  classifyRoute,
  CRAWLABLE_STOREFRONT_PATHS,
  INDEXABLE_LANDING_PATHS,
} from '../../../seo/routeClassifier';

describe('classifyRoute', () => {
  test('homepage and shop pages stay indexable', () => {
    expect(classifyRoute('/').indexable).toBe(true);
    expect(classifyRoute('/dog').indexable).toBe(true);
    expect(classifyRoute('/products').indexable).toBe(true);
  });

  test('brand story pages are indexable storefront URLs', () => {
    expect(classifyRoute('/our-promise')).toMatchObject({ indexable: true, status: 'indexable', routeType: 'static' });
    expect(classifyRoute('/for-pet-parents')).toMatchObject({ indexable: true, routeType: 'static' });
    expect(classifyRoute('/from-queens')).toMatchObject({ indexable: true, routeType: 'static' });
    expect(classifyRoute('/editorial-standards')).toMatchObject({
      indexable: true,
      status: 'indexable',
      routeType: 'static',
    });
  });

  test('NYC landing pages are indexable, not doorways', () => {
    expect(classifyRoute('/dog-food-delivery-nyc')).toMatchObject({
      indexable: true,
      status: 'indexable',
      routeType: 'landing',
    });
    expect(classifyRoute('/best-dog-food-sensitive-stomach-diarrhea').indexable).toBe(true);
    expect(classifyRoute('/pet-supplies-queens-ny').indexable).toBe(true);
    expect(INDEXABLE_LANDING_PATHS.size).toBeGreaterThan(10);
  });

  test('legacy /pay sends shoppers to checkout instead of a 404', () => {
    expect(classifyRoute('/pay')).toMatchObject({
      status: 'redirect',
      redirectTo: '/checkout',
      indexable: false,
    });
  });

  test('policy aliases 301 to the canonical legal URLs', () => {
    expect(classifyRoute('/privacy-policy')).toMatchObject({
      status: 'redirect',
      redirectTo: '/privacy',
      routeType: 'alias-redirect',
    });
    expect(classifyRoute('/cookie-policy')).toMatchObject({
      status: 'indexable',
      indexable: true,
      canonicalPath: '/cookie-policy',
    });
    expect(classifyRoute('/terms-of-service').redirectTo).toBe('/terms');
    expect(classifyRoute('/shipping-policy').redirectTo).toBe('/shipping');
    expect(classifyRoute('/shop').redirectTo).toBe('/products');
  });

  test('/returns is a noindex account utility, not a public policy page', () => {
    expect(classifyRoute('/returns')).toMatchObject({
      indexable: false,
      status: 'noindex',
      routeType: 'utility',
    });
    expect(classifyRoute('/return-policy')).toMatchObject({
      indexable: true,
      status: 'indexable',
    });
  });

  test('legacy /blog consolidates onto /learning', () => {
    expect(classifyRoute('/blog')).toMatchObject({
      status: 'redirect',
      redirectTo: '/learning',
      indexable: false,
      routeType: 'legacy-blog',
    });
    expect(classifyRoute('/blog/')).toMatchObject({
      status: 'redirect',
      redirectTo: '/learning',
    });
  });

  test('legacy /blog/:slug consolidates onto /learning/:slug', () => {
    expect(classifyRoute('/blog/how-to-groom-a-cat')).toMatchObject({
      status: 'redirect',
      redirectTo: '/learning/how-to-groom-a-cat',
      indexable: false,
      routeType: 'legacy-blog',
    });
    // Thin CMS target stays reachable but noindex until rewritten.
    expect(classifyRoute('/learning/how-to-groom-a-cat')).toMatchObject({
      status: 'noindex',
      indexable: false,
      routeType: 'learning',
    });
  });

  test('neighborhood blog copies redirect onto borough hubs', () => {
    expect(classifyRoute('/learning/pet-food-delivery-in-east-flatbush-brooklyn-ny-petshiwu')).toMatchObject({
      status: 'redirect',
      indexable: false,
      redirectTo: '/learning/pet-food-delivery-brooklyn-ny-petshiwu',
      routeType: 'blog-redirect',
    });
  });

  test('thin CMS learning copies are noindex until rewritten; featured stay indexable', () => {
    const thinCopies = [
      '/learning/how-to-create-a-dog-grooming-schedule-at-home',
      '/learning/best-golden-retriever-food-delivery-in-jackson-heights-queens-nyc-2026-guide',
      '/learning/pet-supplies-bishan-singapore-2026-same-day-delivery-guide',
    ];
    for (const pathName of thinCopies) {
      expect(classifyRoute(pathName)).toMatchObject({
        status: 'noindex',
        indexable: false,
        canonicalPath: pathName,
        routeType: 'learning',
      });
    }
    expect(classifyRoute('/learning/foods-toxic-to-dogs')).toMatchObject({
      status: 'indexable',
      indexable: true,
      routeType: 'static-learning',
    });
  });

  test('static education guides stay indexable on their own URLs', () => {
    expect(classifyRoute('/learning/best-dog-food-sensitive-stomach')).toMatchObject({
      status: 'indexable',
      indexable: true,
      routeType: 'static-learning',
    });
    expect(classifyRoute('/learning/best-fresh-dog-food-2026')).toMatchObject({
      status: 'indexable',
      indexable: true,
      routeType: 'static-learning',
    });
    expect(classifyRoute('/care-guides')).toMatchObject({
      status: 'indexable',
      routeType: 'static',
    });
  });

  test('search and neural are noindex utility pages', () => {
    expect(classifyRoute('/search')).toMatchObject({ indexable: false, status: 'noindex' });
    expect(classifyRoute('/neural')).toMatchObject({ indexable: false, status: 'noindex' });
    expect(classifyRoute('/scan')).toMatchObject({ indexable: false, status: 'noindex' });
  });

  test('unknown keyword URLs stay noindex doorways', () => {
    expect(classifyRoute('/cheap-dog-food-delivery-nyc')).toMatchObject({
      indexable: false,
      routeType: 'doorway',
    });
  });

  test('nested product hierarchy URLs redirect to the 3-segment canonical', () => {
    expect(
      classifyRoute(
        '/fish/marine-amp-freshwater/maintenance--repair/top-fin-upgraded-easy-pump-gravel-vacuum'
      )
    ).toMatchObject({
      status: 'redirect',
      routeType: 'nested-product',
      redirectTo:
        '/fish/maintenance--repair/top-fin-upgraded-easy-pump-gravel-vacuum',
    });
    expect(
      classifyRoute(
        '/cat/food--treats/wet-food/weruva-classics-wowzer-meowzer-wet-cat-food-variety-pack-12ct'
      ).redirectTo
    ).toBe('/cat/wet-food/weruva-classics-wowzer-meowzer-wet-cat-food-variety-pack-12ct');
    expect(
      classifyRoute(
        '/dog/supplies/clothing--shoes/costumes/rubies-pet-shop-halloween-frozen-olaf-woody-dog--cat-costume'
      ).redirectTo
    ).toBe(
      '/dog/costumes/rubies-pet-shop-halloween-frozen-olaf-woody-dog--cat-costume'
    );
  });

  test('the 3-segment product URL stays indexable', () => {
    expect(classifyRoute('/cat/wet-food/weruva-classics-wowzer-meowzer-wet-cat-food-variety-pack-12ct')).toMatchObject({
      status: 'indexable',
      routeType: 'product',
    });
  });

  test('query variants are noindex', () => {
    expect(classifyRoute('/dog?sort=price-asc').indexable).toBe(false);
  });

  test('allowlisted brand collections are indexable shop URLs', () => {
    expect(classifyRoute('/brand')).toMatchObject({
      indexable: true,
      status: 'indexable',
      routeType: 'brand-index',
    });
    expect(classifyRoute('/brand/merrick')).toMatchObject({
      indexable: true,
      status: 'indexable',
      routeType: 'brand',
    });
    expect(classifyRoute('/brand/hills-science-diet')).toMatchObject({
      indexable: true,
      routeType: 'brand',
    });
    expect(classifyRoute('/brand/purina-pro-plan').indexable).toBe(true);
    expect(classifyRoute('/brand/purina-cat-chow').indexable).toBe(true);
  });

  test('unknown brand slugs are 404, not thin doorways', () => {
    expect(classifyRoute('/brand/not-a-real-brand')).toMatchObject({
      indexable: false,
      status: 'notFound',
      routeType: 'unknown-brand',
    });
    expect(classifyRoute('/brand/merrick/extra')).toMatchObject({
      status: 'notFound',
      routeType: 'unknown-brand',
    });
  });

  test('filtered brand query pages stay noindex', () => {
    expect(classifyRoute('/products?brand=Merrick')).toMatchObject({
      indexable: false,
      status: 'noindex',
      routeType: 'query-variant',
    });
  });

  test('thin neighborhood copies redirect to a real landing page', () => {
    expect(classifyRoute('/dog-food-delivery-flushing-queens')).toMatchObject({
      indexable: false,
      status: 'redirect',
      redirectTo: '/dog-food-delivery-nyc',
      routeType: 'neighborhood-redirect',
    });
    expect(classifyRoute('/cat-food-delivery-williamsburg-brooklyn').redirectTo).toBe(
      '/cat-food-delivery-nyc'
    );
  });
});

describe('full-site crawl list', () => {
  test('every storefront path is indexable', () => {
    for (const pagePath of CRAWLABLE_STOREFRONT_PATHS) {
      expect(classifyRoute(pagePath)).toMatchObject({
        indexable: true,
        status: 'indexable',
      });
    }
  });

  test('robots.txt explicitly allows every NYC landing and shop page', () => {
    const robots = fs.readFileSync(
      path.join(__dirname, '../../../../../frontend/public/robots.txt'),
      'utf8'
    );
    expect(robots).toContain('Allow: /');
    expect(robots).toContain('Sitemap: https://www.petshiwu.com/sitemap.xml');
    for (const pagePath of CRAWLABLE_STOREFRONT_PATHS) {
      if (pagePath === '/') continue;
      expect(robots).toContain(`Allow: ${pagePath}`);
    }
  });

  test('robots.txt blocks query-string crawl waste without blocking shop pages', () => {
    const robots = fs.readFileSync(
      path.join(__dirname, '../../../../../frontend/public/robots.txt'),
      'utf8'
    );
    expect(robots).toContain('Disallow: /*?');
    expect(robots).toContain('Disallow: /dog?');
    expect(robots).toContain('Disallow: /products?');
    expect(robots).toContain('Disallow: /search');
    expect(robots).toContain('Allow: /dog');
    expect(robots).toContain('Allow: /products');
    expect(robots).toContain('Allow: /feeds');
    expect(robots).toContain('Allow: /feeds/google.xml');
  });

  test('small-pet catalog URLs canonicalize to /small-animal', () => {
    expect(canonicalPetSlug('small-pet')).toBe('small-animal');
    expect(canonicalPetSlug('dog')).toBe('dog');
  });
});
