/**
 * First-wave HTML extras for Greater Boston SEO hubs.
 * Honest ship-to-Boston copy only — no same-day Boston claims.
 */

export const BOSTON_HUB_PATHS = new Set([
  '/dog-food-delivery-boston',
  '/cat-food-delivery-boston',
  '/pet-supplies-delivery-boston',
]);

export const BOSTON_NEIGHBORHOOD_PATHS = [
  '/pet-supplies-cambridge-ma',
  '/pet-supplies-somerville-ma',
  '/pet-supplies-brookline-ma',
  '/pet-supplies-south-end-boston',
  '/pet-supplies-jamaica-plain-boston',
  '/pet-supplies-seaport-boston',
  '/pet-supplies-allston-brighton-boston',
  '/pet-supplies-dorchester-boston',
  '/pet-supplies-quincy-ma',
  '/pet-supplies-newton-ma',
] as const;

export const BOSTON_INDEXABLE_PATHS = [
  ...BOSTON_HUB_PATHS,
  ...BOSTON_NEIGHBORHOOD_PATHS,
] as const;

export const BOSTON_HUB_COMPARE_HEADING = 'Why Boston pet owners pick Petshiwü';
export const BOSTON_HUB_SHIP_HEADING = 'How shipping to Boston works';

export const BOSTON_HUB_SHIP_BODY =
  'Orders ship nationwide in 2–5 business days (contiguous US except Alaska and Hawaii). Free shipping on orders $49+. $7 delivery under $49. Same-day is New York City only on locally stocked items. Jackson Heights is warehouse and office, not a store. We only deliver.';

export const BOSTON_HUB_COMPARE_ROWS: Array<{
  label: string;
  petshiwu: string;
  localShop: string;
  national: string;
}> = [
  {
    label: 'Free delivery',
    petshiwu: 'Free shipping on orders $49+ ($7 under)',
    localShop: 'Often $100+ for local free delivery',
    national: 'Usually $49+, similar speed',
  },
  {
    label: 'Catalog',
    petshiwu: '10,000+ SKUs including vet diets',
    localShop: 'Hundreds of shelf items',
    national: 'Huge catalog, little Boston-local content',
  },
  {
    label: 'Autoship',
    petshiwu: 'None required. Buy once.',
    localShop: 'Varies',
    national: 'Usually a subscription',
  },
  {
    label: 'Urgent local delivery',
    petshiwu: 'Not yet in Boston — 2–5 day ship (honest)',
    localShop: 'Yes within a small radius',
    national: 'Apps/stores win urgency',
  },
];

export const BOSTON_HUB_LINKS: Array<{ path: string; title: string; text: string }> = [
  {
    path: '/dog-food-delivery-boston',
    title: 'Dog food delivery Boston',
    text: 'Dry, wet, puppy, senior, and vet diets — free over $49.',
  },
  {
    path: '/cat-food-delivery-boston',
    title: 'Cat food delivery Boston',
    text: 'Wet, dry, litter, and specialty diets shipped to Greater Boston.',
  },
  {
    path: '/pet-supplies-delivery-boston',
    title: 'Pet supplies delivery Boston',
    text: '10,000+ SKUs. Free over $49. No Autoship required.',
  },
  {
    path: '/pet-supplies-cambridge-ma',
    title: 'Pet supplies Cambridge',
    text: 'Apartment-friendly shipping to Cambridge ZIPs.',
  },
];

export function isBostonShoppableHub(pathname: string): boolean {
  const path = pathname.split('?')[0].replace(/\/$/, '') || '/';
  return BOSTON_HUB_PATHS.has(path);
}

export function isBostonLandingPath(pathname: string): boolean {
  const path = pathname.split('?')[0].replace(/\/$/, '') || '/';
  return (BOSTON_INDEXABLE_PATHS as readonly string[]).includes(path);
}

export function buildBostonHubLinkHtml(excludePath = ''): string {
  const links = BOSTON_HUB_LINKS.filter((item) => item.path !== excludePath)
    .map((item) => `<li><a href="https://www.petshiwu.com${item.path}">${item.title}</a> — ${item.text}</li>`)
    .join('');
  return `<h2>Ships to Boston in 2–5 business days</h2><ul>${links}</ul>`;
}

export function buildBostonHubShopHtml(): string {
  const rows = BOSTON_HUB_COMPARE_ROWS.map(
    (row) =>
      `<tr><th scope="row">${row.label}</th><td>${row.petshiwu}</td><td>${row.localShop}</td><td>${row.national}</td></tr>`
  ).join('');

  return `
  <h2>${BOSTON_HUB_COMPARE_HEADING}</h2>
  <table>
    <thead><tr><th> </th><th>Petshiwü</th><th>Local Boston shops</th><th>National sites / apps</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <h2>${BOSTON_HUB_SHIP_HEADING}</h2>
  <p>${BOSTON_HUB_SHIP_BODY}</p>`;
}
