import {
  buildBlogHtml,
  buildCanonicalProductPath,
  buildCareGuideHtml,
  buildCategoryHtml,
  buildEducationHubHtml,
  buildHomepageHtml,
  buildPetTypeCollectionHtml,
  buildProductHtml,
  buildReturnPolicyHtml,
  buildSeoLandingHtmlFromProducts,
  buildBrandCollectionHtml,
  buildShopDepartmentLinkHtml,
  buildStaticLearningHtml,
  canonicalProductHref,
  extractFaqPairs,
  landingTaxonomyForPath,
  normalizeReqPath,
  productAnchorHtml,
  productOfferInStock,
  productOfferPrice,
  productRedirectTarget,
  sanitizeArticleHtml,
} from '../../middleware/botRenderer';

describe('botRenderer product canonical helpers', () => {
  const product = {
    slug: 'nulo-prowess-healthy-weight-adult-cat-wet-food-shreds-in-broth-28-oz',
    petType: 'cat',
    category: { slug: 'wet-food', name: 'Wet Food' },
  };
  const canonical = '/cat/wet-food/nulo-prowess-healthy-weight-adult-cat-wet-food-shreds-in-broth-28-oz';

  describe('buildCanonicalProductPath', () => {
    it('builds /{petType}/{categorySlug}/{slug}', () => {
      expect(buildCanonicalProductPath(product)).toBe(canonical);
    });

    it('returns null when petType is missing', () => {
      expect(buildCanonicalProductPath({ slug: 'x', category: { slug: 'wet-food' } })).toBeNull();
    });

    it('returns null when category slug is missing (avoids ambiguous 2-segment path)', () => {
      expect(buildCanonicalProductPath({ slug: 'x', petType: 'cat' })).toBeNull();
      expect(buildCanonicalProductPath({ slug: 'x', petType: 'cat', category: 'wet-food' })).toBeNull();
    });

    it('maps small-pet to the canonical /small-animal host', () => {
      expect(buildCanonicalProductPath({
        slug: 'oxbow-hay',
        petType: 'small-pet',
        category: { slug: 'hay' },
      })).toBe('/small-animal/hay/oxbow-hay');
    });
  });

  describe('normalizeReqPath', () => {
    it('strips query string and trailing slash and decodes', () => {
      expect(normalizeReqPath('/cat/wet-food/foo/?utm=1')).toBe('/cat/wet-food/foo');
      expect(normalizeReqPath('/cat/food%2Dtreats/foo')).toBe('/cat/food-treats/foo');
    });
  });

  describe('productRedirectTarget', () => {
    it('redirects a nested full-hierarchy URL to the canonical', () => {
      expect(
        productRedirectTarget('/cat/food--treats/wet-food/' + product.slug, product)
      ).toBe(canonical);
    });

    it('redirects a deep 5-segment URL to the canonical', () => {
      expect(
        productRedirectTarget('/cat/supplies/food--treats/wet-food/' + product.slug, product)
      ).toBe(canonical);
    });

    it('does NOT redirect when the request is already canonical (no loop)', () => {
      expect(productRedirectTarget(canonical, product)).toBeNull();
      expect(productRedirectTarget(canonical + '/', product)).toBeNull();
    });

    it('does NOT redirect when canonical cannot be built', () => {
      expect(productRedirectTarget('/anything', { slug: 'x', petType: 'cat' })).toBeNull();
    });
  });
});

describe('buildHomepageHtml delivery-only schema', () => {
  const template = `<!DOCTYPE html><html><head>
<title>Petshiwu</title>
<meta name="description" content="old" />
</head><body><div id="root"></div></body></html>`;

  const html = buildHomepageHtml(template);
  const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (m) => JSON.parse(m[1])
  );
  const localBusiness = scripts.find((s) => s['@id'] === 'https://www.petshiwu.com/#localbusiness');

  it('uses OnlineStore + LocalBusiness, not PetStore', () => {
    expect(localBusiness).toBeDefined();
    expect(localBusiness['@type']).toEqual(['OnlineStore', 'LocalBusiness']);
    expect(JSON.stringify(localBusiness)).not.toContain('PetStore');
  });

  it('does not publish a storefront map pin', () => {
    expect(localBusiness.hasMap).toBeUndefined();
    expect(html).not.toContain('hasMap');
  });

  it('tells crawlers the Jackson Heights site is office/warehouse only', () => {
    expect(localBusiness.description).toMatch(/office and warehouse only/i);
    expect(localBusiness.description).toMatch(/not a store. We only deliver/i);
    expect(localBusiness.areaServed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'United States' }),
        expect.objectContaining({ name: 'New York City' }),
        expect.objectContaining({ name: 'Queens' }),
      ])
    );
    expect(localBusiness.aggregateRating).toBeUndefined();
    expect(JSON.stringify(localBusiness.sameAs || [])).not.toContain('twitter.com');
  });

  it('points Googlebot at the four NYC hubs without claiming same-day nationwide', () => {
    expect(html).toContain('href="https://www.petshiwu.com/dog-food-delivery-nyc"');
    expect(html).toContain('href="https://www.petshiwu.com/cat-food-delivery-nyc"');
    expect(html).toContain('href="https://www.petshiwu.com/pet-supplies-delivery-nyc"');
    expect(html).toContain('href="https://www.petshiwu.com/pet-supplies-queens-ny"');
    expect(html).toMatch(/shipped items in 2-5 business days/i);
    expect(html).toContain('href="https://www.petshiwu.com/dog/food"');
    expect(html).toContain('href="https://www.petshiwu.com/dog"');
    expect(html).toContain('href="https://www.petshiwu.com/products"');
  });

  it('does not claim a 24/7 call center', () => {
    expect(localBusiness.openingHoursSpecification).toBeUndefined();
    const organization = scripts.find((s) => s['@type'] === 'Organization');
    expect(organization?.contactPoint?.hoursAvailable).toBeUndefined();
    expect(html).not.toMatch(/24\/7/);
  });
});

describe('buildReturnPolicyHtml', () => {
  const template = `<!DOCTYPE html><html><head>
<title>Petshiwu</title>
<meta name="description" content="old" />
</head><body>
<div id="root"></div>
<div class="ps-sr-only"><h2>Shop by Pet Type</h2><p>Homepage dump</p></div>
<noscript>
<div class="ps-ns-wrap"><h2>Shop by Pet Type</h2></div>
</noscript>
</body></html>`;

  const html = buildReturnPolicyHtml(template);

  it('replaces homepage crawler copy with a 365-day US return policy', () => {
    expect(html).toContain('365-day return window');
    expect(html).toContain('365 days');
    expect(html).toContain('paid by the customer');
    expect(html).not.toContain('Shop by Pet Type');
    expect(html).not.toContain('FreeReturn');
  });

  it('publishes MerchantReturnPolicy JSON-LD Google Merchant Center can verify', () => {
    const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
      (m) => JSON.parse(m[1])
    );
    const policy = scripts.find((s) => s['@type'] === 'MerchantReturnPolicy');
    expect(policy).toBeDefined();
    expect(policy.merchantReturnDays).toBe(365);
    expect(policy.applicableCountry).toBe('US');
    expect(policy.returnFees).toBe('https://schema.org/ReturnFeesCustomerResponsibility');
    expect(policy.merchantReturnLink).toBe('https://www.petshiwu.com/return-policy');
  });

  it('uses a crawlable title and description that match the live policy', () => {
    expect(html).toContain('<title>Return &amp; Exchange Policy | Petshiwu</title>');
    expect(html).toContain('Return shipping is paid by the customer');
  });

  it('keeps a single Return & Exchange Policy H1', () => {
    expect([...html.matchAll(/<h1[^>]*>/gi)]).toHaveLength(1);
    expect(html).toContain('<h1>Return &amp; Exchange Policy</h1>');
  });
});

describe('SEO landing first-wave HTML', () => {
  const template = `<!DOCTYPE html><html><head>
<title>Petshiwu</title>
<meta name="description" content="old" />
</head><body><h1>Homepage H1</h1><div id="root"></div></body></html>`;

  const products = [
    {
      name: 'Hill\'s Science Diet Adult Dry Dog Food',
      slug: 'hills-science-diet-adult-dry-dog-food',
      brand: 'Hill\'s Science Diet',
      basePrice: 54.99,
      petType: 'dog',
      category: { slug: 'dry-food', name: 'Dry Food' },
    },
    {
      name: 'Royal Canin Indoor Adult Cat Food',
      slug: 'royal-canin-indoor-adult-cat-food',
      brand: 'Royal Canin',
      basePrice: 42.5,
      petType: 'cat',
      category: { slug: 'dry-food', name: 'Dry Food' },
    },
  ];

  const html = buildSeoLandingHtmlFromProducts(
    template,
    '/pet-supplies-delivery-nyc',
    products
  );

  it('uses the same-day NYC title and H1 shoppers see', () => {
    expect(html).toContain(
      '<title>Same-Day Pet Supplies Delivery NYC — Order by 3 PM | Petshiwu</title>'
    );
    expect(html).toContain('<h1>Same-Day Pet Supplies Delivery NYC — Order by 3 PM</h1>');
    expect([...html.matchAll(/<h1[^>]*>/gi)]).toHaveLength(1);
  });

  it('injects Recommended Products with canonical product links', () => {
    expect(html).toContain('<h2>Recommended Products</h2>');
    expect(html).toContain(
      'href="https://www.petshiwu.com/dog/dry-food/hills-science-diet-adult-dry-dog-food"'
    );
    expect(html).toContain(
      'href="https://www.petshiwu.com/cat/dry-food/royal-canin-indoor-adult-cat-food"'
    );
    expect(html).toContain('$54.99');
  });

  it('publishes ItemList JSON-LD for the product module', () => {
    const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
      (m) => JSON.parse(m[1])
    );
    const itemList = scripts.find((s) => s['@type'] === 'ItemList');
    expect(itemList).toBeDefined();
    expect(itemList.numberOfItems).toBe(2);
    expect(itemList.itemListElement[0].url).toBe(
      'https://www.petshiwu.com/dog/dry-food/hills-science-diet-adult-dry-dog-food'
    );
  });

  it('maps dog and cat landings to the matching catalog filter', () => {
    expect(landingTaxonomyForPath('/dog-food-delivery-nyc')).toEqual({ petType: 'dog' });
    expect(landingTaxonomyForPath('/cat-food-delivery-nyc')).toEqual({ petType: 'cat' });
    expect(landingTaxonomyForPath('/pet-supplies-delivery-nyc')).toEqual({});
  });

  it('adds ZIP, compare, and nationwide copy without dropping products', () => {
    expect(html).toContain('Check your ZIP — same-day NYC, or 2-5 business days on shipped items');
    expect(html).toContain('Why NYC shoppers pick Petshiwü first');
    expect(html).toContain('Nationwide delivery in 2-5 business days');
    expect(html).not.toContain('not same-day outside NYC');
    expect(html).not.toMatch(/do not claim/i);
    expect(html).toContain('<h2>Recommended Products</h2>');
    expect(html).toContain('hills-science-diet-adult-dry-dog-food');
    expect(html).toContain('/cat-food-delivery-nyc');
    expect(html).toContain('/pet-supplies-queens-ny');
  });
});

describe('shoppable brand collection HTML', () => {
  const template = `<!DOCTYPE html><html><head>
<title>Petshiwu</title>
<meta name="description" content="old" />
</head><body><h1>Old</h1><div id="root"></div></body></html>`;

  const products = [
    {
      name: 'Merrick Grain Free Real Texas Beef Dry Dog Food',
      slug: 'merrick-grain-free-real-texas-beef-dry-dog-food',
      brand: 'Merrick',
      basePrice: 64.99,
      petType: 'dog',
      category: { slug: 'dry-food', name: 'Dry Food' },
    },
  ];

  it('gives Merrick its own title, H1, and product links', () => {
    const html = buildBrandCollectionHtml(template, '/brand/merrick', products);
    expect(html).toContain('<title>Merrick | In stock · free ship $49+ | Petshiwu</title>');
    expect(html).toContain('<h1>Shop Merrick</h1>');
    expect(html).toContain('href="https://www.petshiwu.com/dog/dry-food/merrick-grain-free-real-texas-beef-dry-dog-food"');
    expect(html).toContain('Nationwide delivery in 2-5 business days');
    expect(html).not.toMatch(/do not claim/i);
  });

  it('lists every allowlisted brand on /brand', () => {
    const html = buildBrandCollectionHtml(template, '/brand');
    expect(html).toContain('<title>Shop Pet Food Brands | In stock · free ship $49+ | Petshiwu</title>');
    expect(html).toContain('<h1>Shop pet food brands</h1>');
    expect(html).toContain('href="https://www.petshiwu.com/brand/merrick"');
    expect(html).toContain('href="https://www.petshiwu.com/brand/hills-science-diet"');
    expect(html).toContain('href="https://www.petshiwu.com/brand/purina-cat-chow"');
  });
});

describe('product offer price in first-wave HTML', () => {
  const template = `<!DOCTYPE html><html><head>
<title>Petshiwu</title>
<meta name="description" content="old" />
</head><body><div id="root"></div></body></html>`;

  it('treats variant stock as in stock even when totalStock is missing', () => {
    expect(
      productOfferInStock({
        variants: [{ stock: 30 }, { stock: 30 }],
      })
    ).toBe(true);
    expect(
      productOfferInStock({
        totalStock: 0,
        variants: [{ stock: 12 }],
      })
    ).toBe(true);
    const html = buildProductHtml(
      template,
      {
        name: 'Feline Pine Non-Clumping Pine Cat Litter',
        slug: 'feline-pine-non-clumping-pine-cat-litter',
        brand: 'Feline Pine',
        basePrice: 11.19,
        petType: 'cat',
        category: { slug: 'litter-waste-disposal', name: 'Litter' },
        images: ['https://petshiwu-cdn.b-cdn.net/products/pine.jpg'],
        description: 'Pine litter.',
        variants: [{ sku: '2621192', price: 11.19, stock: 30 }],
      },
      'feline-pine-non-clumping-pine-cat-litter'
    );
    expect(html).toContain('https://schema.org/InStock');
    expect(html).toContain('product:availability" content="in stock"');
    expect(html).not.toContain('OutOfStock');
  });

  it('trusts variant stock over a stale inStock flag', () => {
    expect(productOfferInStock({ inStock: false, variants: [{ stock: 30 }] })).toBe(true);
    expect(productOfferInStock({ variants: [{ stock: 0 }, { stock: 0 }] })).toBe(false);
    expect(productOfferInStock({ totalStock: 0 })).toBe(false);
  });

  it('uses basePrice, then the first variant price if basePrice is missing', () => {
    expect(productOfferPrice({ basePrice: 14.39 })).toBe(14.39);
    expect(productOfferPrice({ basePrice: 0, variants: [{ price: 52.99 }] })).toBe(52.99);
    expect(productOfferPrice({ variants: [{ price: 0 }, { price: 2.39 }] })).toBe(2.39);
    expect(productOfferPrice({})).toBe(0);
  });

  it('puts a visible dollar price and Offer schema in the HTML Google Shopping fetches', () => {
    const html = buildProductHtml(
      template,
      {
        name: 'Pet Botanics Training Reward Freeze Dried Dog Treat - Beef Liver',
        slug: 'pet-botanics-training-reward-freeze-dried-dog-treat-beef-liver',
        brand: 'Pet Botanics',
        basePrice: 14.39,
        inStock: true,
        totalStock: 12,
        petType: 'dog',
        category: { slug: 'training-treats', name: 'Training Treats' },
        images: ['https://petshiwu-cdn.b-cdn.net/products/6946b2708cb303af8765b681.jpg'],
        description: 'Freeze-dried beef liver training treats.',
      },
      'pet-botanics-training-reward-freeze-dried-dog-treat-beef-liver'
    );
    expect(html).toContain('$14.39');
    expect(html).toContain('product:price:amount" content="14.39"');
    expect(html).toContain('"price":"14.39"');
    expect(html).toContain('"@type":"Offer"');
    expect(html).toContain('In stock · free ship $49+');
    expect(html).not.toContain('... | Petshiwu');
    expect(html).toContain('Same-day delivery in NYC on locally stocked items. Arrives in 2-5 business days everywhere else in the US.');
    expect(html).toContain('Does not ship to Alaska or Hawaii.');
    expect(html).not.toContain('Not eligible for same-day delivery');
  });

  it('prints the nationwide window and $7 offer for a TopDawg product', () => {
    const html = buildProductHtml(
      template,
      {
        name: 'Durable Rope Tug Toy',
        slug: 'durable-rope-tug-toy',
        brand: 'TopDawg',
        basePrice: 12,
        inStock: true,
        tags: ['topdawg'],
        petType: 'dog',
        category: { slug: 'toys', name: 'Toys' },
        description: 'A rope toy.',
      },
      'durable-rope-tug-toy'
    );
    expect(html).toContain(
      'Not eligible for same-day delivery - ships nationwide, arrives in 2-5 business days ($7 delivery under $49, Free shipping on orders $49+)'
    );
    expect(html).toContain('Does not ship to Alaska or Hawaii');
    expect(html).toContain('"value":"7"');
    expect(html).not.toContain('Delivered in 2-5 business days');
  });
});

const ARTICLE_TEMPLATE = `<!DOCTYPE html><html><head>
<title>Petshiwu</title>
<meta name="description" content="old" />
</head><body><div id="root"></div></body></html>`;

describe('blog and care-guide bot HTML', () => {
  it('strips scripts and demotes extra H1s so the injected title stays the only H1', () => {
    expect(sanitizeArticleHtml('<h1>Inner title</h1><script>alert(1)</script><p onclick="x">Safe</p>')).toBe(
      '<h2>Inner title</h2><p>Safe</p>'
    );
  });

  it('extracts FAQ pairs from H2/H3 plus following paragraphs', () => {
    const pairs = extractFaqPairs(`
      <h2>How often should I feed my dog?</h2>
      <p>Most adult dogs do well with two meals a day, morning and evening.</p>
      <h2>What food is best for puppies?</h2>
      <p>Choose a complete puppy formula with DHA to support brain development.</p>
    `);
    expect(pairs).toHaveLength(2);
    expect(pairs[0].question).toBe('How often should I feed my dog?');
    expect(pairs[0].answer).toMatch(/two meals a day/);
  });

  it('serves the full article body to crawlers instead of an excerpt teaser', () => {
    const html = buildBlogHtml(ARTICLE_TEMPLATE, {
      title: 'How to Groom a Cat',
      slug: 'how-to-groom-a-cat',
      content: '<h1>How to Groom a Cat</h1><p>Brush your cat several times a week to reduce hairballs in NYC apartments.</p>',
      excerpt: 'Short excerpt only',
      featuredImage: 'https://cdn.example.com/cat.jpg',
      metaDescription: 'Grooming tips for cats in NYC apartments.',
      publishedAt: '2026-01-15T00:00:00.000Z',
      author: { name: 'Aisha Khan' },
    });
    expect(html).toContain('Brush your cat several times a week');
    expect(html).not.toContain('Read Full Article');
    // Page title is the only H1; the inner content H1 is demoted to H2.
    expect([...html.matchAll(/<h1[^>]*>/gi)]).toHaveLength(1);
    expect(html).toContain('<h1>How to Groom a Cat</h1>');
    expect(html).toContain('<h2>How to Groom a Cat</h2>');
    expect(html).toContain('<article');
    expect(html).toContain('"@type":"Article"');
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).toContain('https://www.petshiwu.com/learning/how-to-groom-a-cat');
    expect(html).toContain('Aisha Khan');
  });

  it('serves care-guide sections as crawlable article HTML with FAQ schema', () => {
    const html = buildCareGuideHtml(ARTICLE_TEMPLATE, {
      title: 'Puppy Feeding Schedule',
      slug: 'puppy-feeding-schedule',
      content: '',
      excerpt: 'Excerpt only',
      metaDescription: 'How often to feed a puppy in the first months.',
      featuredImage: 'https://cdn.example.com/puppy.jpg',
      publishedAt: '2026-02-01T00:00:00.000Z',
      author: { name: 'Petshiwu' },
      sections: [
        {
          title: 'How often should I feed a puppy?',
          content: '<p>Young puppies usually need three to four meals a day until they are six months old.</p>',
          order: 1,
        },
        {
          title: 'When can puppies eat adult food?',
          content: '<p>Most puppies can switch to adult food around 12 months, depending on breed size.</p>',
          order: 2,
        },
      ],
    });
    expect(html).toContain('three to four meals a day');
    expect(html).not.toContain('Read Full Article');
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain('How often should I feed a puppy?');
    expect(html).toContain('https://www.petshiwu.com/care-guides/puppy-feeding-schedule');
    expect(html).toContain('twitter:title');
    expect(html).toContain('og:type');
  });
});

describe('education hub and static learning HTML', () => {
  it('puts article links in first-wave /learning HTML', () => {
    const html = buildEducationHubHtml(ARTICLE_TEMPLATE, {
      path: '/learning',
      heading: 'Pet Care Blog, Guides & Tips',
      intro: 'Expert pet care guides from Petshiwu.',
      items: [
        { title: 'How to Groom a Cat', slug: 'how-to-groom-a-cat', excerpt: 'Brush weekly.' },
        { title: 'Best Dog Food for Sensitive Stomachs: A 2026 Expert Guide', slug: 'best-dog-food-sensitive-stomach' },
      ],
    });
    expect(html).toContain('https://www.petshiwu.com/learning/how-to-groom-a-cat');
    expect(html).toContain('https://www.petshiwu.com/learning/best-dog-food-sensitive-stomach');
    expect(html).toContain('"@type":"CollectionPage"');
    expect(html).toContain('rel="canonical" href="https://www.petshiwu.com/learning"');
  });

  it('puts care-guide links in first-wave /care-guides HTML', () => {
    const html = buildEducationHubHtml(ARTICLE_TEMPLATE, {
      path: '/care-guides',
      heading: 'Pet Care Guides',
      intro: 'Species care from Petshiwu.',
      items: [{ title: 'Reptile Care Basics', slug: 'reptile-care-basics-beginners-guide' }],
    });
    expect(html).toContain('https://www.petshiwu.com/care-guides/reptile-care-basics-beginners-guide');
    expect(html).toContain('rel="canonical" href="https://www.petshiwu.com/care-guides"');
  });

  it('serves static education guides as crawlable articles instead of a 404', () => {
    const html = buildStaticLearningHtml(ARTICLE_TEMPLATE, 'best-dog-food-sensitive-stomach');
    expect(html).toContain('https://www.petshiwu.com/learning/best-dog-food-sensitive-stomach');
    expect(html).toContain('Transition slowly over 7');
    expect(html).toContain('"@type":"Article"');
    expect(html).toContain('/blog/kibble-bowl.jpg');
    expect(html).not.toContain('Read Full Article');
  });

  it('serves trending photo guides as crawlable articles', () => {
    const html = buildStaticLearningHtml(ARTICLE_TEMPLATE, 'best-fresh-dog-food-2026');
    expect(html).toContain('https://www.petshiwu.com/learning/best-fresh-dog-food-2026');
    expect(html).toContain('/blog/fresh-dog-food');
    expect(html).toContain('"@type":"Article"');
    expect(html).toContain('Frequently asked questions');
  });
});

describe('first-wave shop collection links', () => {
  const stella = {
    name: "Stella & Chewy's Freeze-Dried Raw Dinner Patties",
    slug: 'stella-and-chewys-freeze-dried-raw-dinner-patties-all-life-stages-dry-dog-food-super-beef',
    brand: "Stella & Chewy's",
    basePrice: 32.99,
    petType: 'dog',
    category: { slug: 'dry-food', name: 'Dry Food' },
  };

  it('never falls back to legacy /products/{slug} hrefs', () => {
    expect(canonicalProductHref(stella)).toBe(
      'https://www.petshiwu.com/dog/dry-food/stella-and-chewys-freeze-dried-raw-dinner-patties-all-life-stages-dry-dog-food-super-beef'
    );
    expect(canonicalProductHref({ slug: 'no-category', petType: 'dog' })).toBeNull();
    expect(productAnchorHtml({ slug: 'no-category', petType: 'dog', name: 'Skip me' })).toBe('');
    expect(productAnchorHtml(stella)).toContain('/dog/dry-food/stella-and-chewys-freeze-dried-raw-dinner-patties-all-life-stages-dry-dog-food-super-beef');
    expect(productAnchorHtml(stella)).not.toContain('/products/stella');
  });

  it('puts canonical product and category links in /dog bot HTML', () => {
    const html = buildPetTypeCollectionHtml(
      ARTICLE_TEMPLATE,
      '/dog',
      [stella],
      [{ name: 'Food', slug: 'food' }, { name: 'Dry Food', slug: 'dry-food' }]
    );
    expect(html).toContain('href="https://www.petshiwu.com/dog/food"');
    expect(html).toContain('href="https://www.petshiwu.com/dog/dry-food"');
    expect(html).toContain(
      'href="https://www.petshiwu.com/dog/dry-food/stella-and-chewys-freeze-dried-raw-dinner-patties-all-life-stages-dry-dog-food-super-beef"'
    );
    expect(html).not.toContain('/products/stella-and-chewys');
    expect(html).toContain('rel="canonical" href="https://www.petshiwu.com/dog"');
    expect(html).toContain('"@type":"ItemList"');
  });

  it('puts canonical product links in /dog/food bot HTML', () => {
    const html = buildCategoryHtml(
      ARTICLE_TEMPLATE,
      { name: 'Food', slug: 'food', description: 'Dog food from Petshiwu.' },
      'dog',
      '/dog/food',
      [stella]
    );
    expect(html).toContain('rel="canonical" href="https://www.petshiwu.com/dog/food"');
    expect(html).toContain(
      'href="https://www.petshiwu.com/dog/dry-food/stella-and-chewys-freeze-dried-raw-dinner-patties-all-life-stages-dry-dog-food-super-beef"'
    );
    expect(html).toContain('href="https://www.petshiwu.com/dog"');
    expect(html).not.toContain('/products/stella-and-chewys');
  });

  it('lists shop departments on the homepage even without a product fetch', () => {
    expect(buildShopDepartmentLinkHtml()).toContain('href="https://www.petshiwu.com/dog/food"');
    const html = buildHomepageHtml(ARTICLE_TEMPLATE, [stella]);
    expect(html).toContain('href="https://www.petshiwu.com/dog/food"');
    expect(html).toContain(
      'href="https://www.petshiwu.com/dog/dry-food/stella-and-chewys-freeze-dried-raw-dinner-patties-all-life-stages-dry-dog-food-super-beef"'
    );
  });
});

