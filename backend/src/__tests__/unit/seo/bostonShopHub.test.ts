import { INDEXABLE_LANDING_PATHS, classifyRoute } from '../../../seo/routeClassifier';
import {
  BOSTON_HUB_PATHS,
  BOSTON_INDEXABLE_PATHS,
  buildBostonHubLinkHtml,
  buildBostonHubShopHtml,
  isBostonLandingPath,
  isBostonShoppableHub,
} from '../../../seo/bostonShopHub';

describe('bostonShopHub first-wave extras', () => {
  it('marks Boston hubs and neighborhoods indexable', () => {
    expect(BOSTON_HUB_PATHS.size).toBe(3);
    expect(BOSTON_INDEXABLE_PATHS).toHaveLength(13);
    for (const path of BOSTON_INDEXABLE_PATHS) {
      expect(INDEXABLE_LANDING_PATHS.has(path)).toBe(true);
      expect(classifyRoute(path).indexable).toBe(true);
      expect(classifyRoute(path).status).toBe('indexable');
      expect(isBostonLandingPath(path)).toBe(true);
    }
    for (const path of BOSTON_HUB_PATHS) {
      expect(isBostonShoppableHub(path)).toBe(true);
    }
    expect(isBostonShoppableHub('/pet-supplies-cambridge-ma')).toBe(false);
    expect(isBostonLandingPath('/dog-food-delivery-nyc')).toBe(false);
  });

  it('builds compare HTML without claiming same-day Boston', () => {
    const html = buildBostonHubShopHtml();
    expect(html).toContain('Why Boston pet owners pick Petshiwü');
    expect(html).toContain('Free shipping on orders $49+');
    expect(html).toMatch(/2–5 business days|2-5 business days/i);
    expect(html).not.toMatch(/same-day delivery in Boston/i);
    expect(html).not.toMatch(/same day delivery in Boston/i);
    expect(html).toMatch(/Not yet in Boston/i);
  });

  it('cross-links Boston hubs without self-link', () => {
    const html = buildBostonHubLinkHtml('/dog-food-delivery-boston');
    expect(html).toContain('/cat-food-delivery-boston');
    expect(html).toContain('/pet-supplies-delivery-boston');
    expect(html).toContain('/pet-supplies-cambridge-ma');
    expect(html).not.toContain('href="https://www.petshiwu.com/dog-food-delivery-boston"');
    expect(html).toMatch(/Ships to Boston in 2–5 business days/i);
  });
});
