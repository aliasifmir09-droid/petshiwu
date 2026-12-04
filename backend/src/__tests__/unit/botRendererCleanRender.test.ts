import {
  build404Html,
  buildBlogHtml,
  buildProductHtml,
  buildReturnPolicyHtml,
  prepareNonHomeTemplate,
  stripGlobalSiteSchema,
  stripHomepageShell,
} from '../../middleware/botRenderer';

const shellTemplate = `<!DOCTYPE html><html><head>
<title>Premium Pet Food &amp; Supplies | Petshiwu</title>
<meta name="description" content="Shop premium pet food, toys, and supplies for all pets at Petshiwu." />
<link rel="canonical" href="https://www.petshiwu.com/" />
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","@id":"https://www.petshiwu.com/#organization","name":"Petshiwu"}</script>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","@id":"https://www.petshiwu.com/#website","name":"Petshiwu"}</script>
<script type="application/ld+json">{"@context":"https://schema.org","@type":["OnlineStore","LocalBusiness"],"@id":"https://www.petshiwu.com/#localbusiness","name":"Petshiwu"}</script>
</head><body>
<div id="static-shell" aria-hidden="false">
  <div class="ps-loader"><p>Loading Petshiwu</p></div>
  <div class="ps-sr-only"><p>Homepage dump about 10,000+ pet products</p></div>
  <noscript><div class="ps-ns-wrap"><h1>10,000+ pet products, shipped nationwide.</h1></div></noscript>
</div>
<div id="root"></div>
</body></html>`;

describe('prepareNonHomeTemplate', () => {
  it('removes the homepage static shell and global site schema', () => {
    const html = prepareNonHomeTemplate(shellTemplate);
    expect(html).not.toContain('id="static-shell"');
    expect(html).not.toContain('10,000+ pet products, shipped nationwide.');
    expect(html).not.toContain('Homepage dump');
    expect(html).not.toContain('#organization');
    expect(html).not.toContain('#website');
    expect(html).not.toContain('#localbusiness');
    expect(html).toContain('<div id="root"></div>');
  });

  it('keeps page-specific Product JSON-LD while stripping globals', () => {
    const withProduct = shellTemplate.replace(
      '</head>',
      `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Demo Food"}</script>\n</head>`
    );
    const html = stripGlobalSiteSchema(stripHomepageShell(withProduct));
    const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
      (m) => JSON.parse(m[1])
    );
    expect(scripts).toHaveLength(1);
    expect(scripts[0]['@type']).toBe('Product');
  });
});

describe('build404Html', () => {
  const html = build404Html(shellTemplate);

  it('uses a clean not-found title, body, and noindex', () => {
    expect(html).toContain('<title>Page Not Found | Petshiwu</title>');
    expect(html).toContain('<h1>Page not found</h1>');
    expect(html).toMatch(/name="robots" content="noindex, nofollow, noarchive"/);
    expect(html).not.toContain('rel="canonical"');
  });

  it('does not reuse homepage body or store schema', () => {
    expect(html).not.toContain('id="static-shell"');
    expect(html).not.toContain('10,000+ pet products, shipped nationwide.');
    expect(html).not.toContain('#organization');
    expect(html).not.toContain('#localbusiness');
    expect(html).not.toContain('"@type":"Product"');
  });
});

describe('non-home builders leave the homepage shell behind', () => {
  it('product HTML keeps Product schema and drops the homepage shell', () => {
    const html = buildProductHtml(
      shellTemplate,
      {
        name: 'Pedigree Puppy Wet Food',
        slug: 'pedigree-puppy-wet-food',
        brand: 'Pedigree',
        basePrice: 1.99,
        inStock: true,
        totalStock: 12,
        petType: 'dog',
        category: { slug: 'canned-food', name: 'Canned Food' },
        images: ['https://www.petshiwu.com/og-image.jpg'],
        description: 'A short puppy wet food description.',
      },
      'pedigree-puppy-wet-food'
    );
    expect(html).toContain('Pedigree Puppy Wet Food');
    expect(html).not.toContain('id="static-shell"');
    expect(html).not.toContain('10,000+ pet products, shipped nationwide.');
    expect(html).not.toContain('#organization');
    expect([...html.matchAll(/<h1[^>]*>/gi)]).toHaveLength(1);
    expect(html).toMatch(/<h1[^>]*>Pedigree Puppy Wet Food<\/h1>/);
    const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
      (m) => JSON.parse(m[1])
    );
    expect(scripts.some((s) => s['@type'] === 'Product')).toBe(true);
  });

  it('blog HTML keeps a single article H1 after shell stripping', () => {
    const html = buildBlogHtml(shellTemplate, {
      title: 'How to Choose a Pet Sitter',
      slug: 'how-to-choose-a-pet-sitter',
      content: '<h1>Wrong inner title</h1><p>Practical steps for pet parents.</p>',
      excerpt: 'Practical steps',
      metaDescription: 'Practical steps for pet parents.',
      publishedAt: '2026-01-01T00:00:00.000Z',
      author: { name: 'Petshiwu Care Desk' },
    });
    expect([...html.matchAll(/<h1[^>]*>/gi)]).toHaveLength(1);
    expect(html).toContain('<h1>How to Choose a Pet Sitter</h1>');
    expect(html).toContain('Practical steps for pet parents.');
    expect(html).not.toContain('id="static-shell"');
  });

  it('return policy HTML puts the policy in #root without homepage dump', () => {
    const html = buildReturnPolicyHtml(shellTemplate);
    expect(html).toContain('365-day return window');
    expect(html).toContain('id="root"');
    expect(html).not.toContain('id="static-shell"');
    expect(html).not.toContain('Homepage dump');
    expect([...html.matchAll(/<h1[^>]*>/gi)]).toHaveLength(1);
  });
});
