import { useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { productService } from '@/services/products';
import ProductCard from '@/components/ProductCard';
import { decodeHtmlEntities } from '@/utils/htmlUtils';
import LoadingSpinner from '@/components/LoadingSpinner';
import SEO from '@/components/SEO';
import StructuredData from '@/components/StructuredData';
import { ChevronRight, Home, CheckCircle, AlertCircle } from 'lucide-react';
import TonightDeliveryHowItWorks from '@/components/TonightDeliveryHowItWorks';
import TonightPromiseCard from '@/components/TonightPromiseCard';
import NycHubCompare from '@/components/NycHubCompare';
import NycHubLinkGrid from '@/components/NycHubLinkGrid';
import BostonHubCompare from '@/components/BostonHubCompare';
import BostonHubLinkGrid from '@/components/BostonHubLinkGrid';
import HubBuyerRatings from '@/components/HubBuyerRatings';
import { TONIGHT, withTonightFaq } from '@/data/tonightDelivery';
import {
  NYC_HUB_NATIONWIDE_BODY,
  NYC_HUB_NATIONWIDE_HEADING,
  NYC_HUB_PATHS,
  withHubFaqs,
} from '@/data/nycShopHub';
import {
  BOSTON_CITY_LEAD,
  BOSTON_HUB_PATHS,
  BOSTON_HUB_SHIP_BODY,
  BOSTON_HUB_SHIP_HEADING,
  BOSTON_SHIP_PROMISE,
  withBostonHubFaqs,
} from '@/data/bostonShopHub';
import { ORDERING_PAUSED } from '@/config/ordering';
import { landingProductQuery } from '@/utils/landingProducts';
import { HOME_CITY_LEAD } from '@/utils/deliveryZones';

interface SEOLandingPageProps {
  keyword: string;
  title: string;
  description: string;
  h1: string;
  introContent: string;
  problemPoints: string[];
  solutionPoints: string[];
  faqItems?: Array<{ question: string; answer: string }>;
  searchTerms: string[];
  petType?: 'dog' | 'cat' | 'other-animals';
  category?: string;
  /** Comma-separated product tags to filter the grid (e.g. 'halloween' for the seasonal shop). */
  productTags?: string;
  /** ZIP + compare + ratings + nationwide. Default on for the four NYC #1 hubs. */
  shoppableHub?: boolean;
  /** Boston pages use ship-to-Boston copy — never inject NYC same-day FAQs. */
  market?: 'nyc' | 'boston';
}

/**
 * SEO Landing Page Component
 * Reusable component for creating optimized landing pages for long-tail keywords
 * Dynamically filters products based on search terms and displays relevant content
 */
const SEOLandingPage = ({
  keyword,
  title,
  description,
  h1,
  introContent,
  problemPoints,
  solutionPoints,
  faqItems: faqItemsProp = [],
  searchTerms,
  petType,
  category,
  productTags,
  shoppableHub,
  market = 'nyc',
}: SEOLandingPageProps) => {
  const [searchParams] = useSearchParams();
  const page = parseInt(searchParams.get('page') || '1');
  const sort = searchParams.get('sort') || 'rating';
  const isBoston = market === 'boston';

  // Paginated/sorted/filtered variants (e.g. ?page=2, ?sort=price) must not be
  // indexed as separate pages — they canonicalize to the clean landing URL.
  const hasQueryVariant = searchParams.toString().length > 0;
  const landingPath = `/${keyword.replace(/\s+/g, '-').toLowerCase()}`;
  const isShoppableHub =
    shoppableHub ??
    (isBoston
      ? (BOSTON_HUB_PATHS as readonly string[]).includes(landingPath)
      : NYC_HUB_PATHS.includes(landingPath as (typeof NYC_HUB_PATHS)[number]));
  const faqItems = useMemo(() => {
    if (isBoston) {
      return isShoppableHub ? withBostonHubFaqs(faqItemsProp) : faqItemsProp;
    }
    return isShoppableHub ? withHubFaqs(withTonightFaq(faqItemsProp)) : withTonightFaq(faqItemsProp);
  }, [faqItemsProp, isBoston, isShoppableHub]);

  const { data: products, isLoading } = useQuery({
    queryKey: ['products', 'seo-landing', keyword, page, sort, petType, category, productTags],
    queryFn: () =>
      productService.getProducts({
        ...landingProductQuery({ page, sort, petType, category, tags: productTags }),
      }),
    staleTime: 30 * 1000,
    gcTime: 5 * 60 * 1000
  });

  // Generate breadcrumbs
  const breadcrumbs = useMemo(() => {
    const crumbs = [
      { label: 'Home', path: '/' },
      { label: 'Products', path: '/products' }
    ];
    if (petType) {
      const petTypeDisplay = petType === 'other-animals' 
        ? 'Other Animals' 
        : petType.charAt(0).toUpperCase() + petType.slice(1);
      crumbs.push({ label: petTypeDisplay, path: `/${petType}` });
    }
    crumbs.push({ label: h1, path: '' });
    return crumbs;
  }, [petType, h1]);

  // Generate FAQ schema
  const faqSchema = useMemo(() => {
    if (faqItems.length === 0) return null;
    return {
      '@context': 'https://schema.org/',
      '@type': 'FAQPage',
      mainEntity: faqItems.map(faq => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer
        }
      }))
    };
  }, [faqItems]);

  return (
    <>
      <SEO
        title={title}
        description={description}
        keywords={searchTerms.join(', ')}
        url={`https://www.petshiwu.com/${keyword.replace(/\s+/g, '-').toLowerCase()}`}
        type="website"
        noindex={hasQueryVariant}
      />
      {faqSchema && <StructuredData type="faq" data={faqSchema} />}
      
      <div className="container mx-auto px-4 lg:px-8 py-8">
        {/* Breadcrumbs */}
        <nav className="mb-6" aria-label="Breadcrumb">
          <ol className="flex items-center space-x-2 text-sm text-gray-600">
            {breadcrumbs.map((crumb, index) => (
              <li key={crumb.path || index} className="flex items-center">
                {index > 0 && <ChevronRight size={16} className="mx-2 text-gray-400" />}
                {index === 0 ? (
                  <Link to={crumb.path} className="hover:text-primary-600 transition-colors flex items-center gap-1">
                    <Home size={16} />
                    {crumb.label}
                  </Link>
                ) : crumb.path ? (
                  <Link to={crumb.path} className="hover:text-primary-600 transition-colors">
                    {crumb.label}
                  </Link>
                ) : (
                  <span className="font-medium text-gray-900">{crumb.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>

        {/* Hero Section */}
        <div className="mb-12">
          <h1 className="text-4xl md:text-5xl font-bold mb-4 text-gray-900">
            {h1}
          </h1>
          <div className="prose prose-lg max-w-none text-gray-700 mb-6">
            <p className="text-base leading-relaxed text-stone-800">
              {isBoston ? BOSTON_CITY_LEAD : HOME_CITY_LEAD}
            </p>
            <p className="mt-3 text-base leading-relaxed">{introContent}</p>
          </div>
          <p className="text-[#1E3A8A] font-semibold">
            {isBoston ? BOSTON_SHIP_PROMISE : TONIGHT.promise}
          </p>
        </div>

        {isShoppableHub && !isBoston ? (
          <TonightPromiseCard variant="landing" shopHref="#in-stock" />
        ) : null}

        {isBoston ? null : <TonightDeliveryHowItWorks compact />}

        {isShoppableHub && !isBoston ? <NycHubCompare /> : null}
        {isShoppableHub && isBoston ? <BostonHubCompare /> : null}

        {isShoppableHub && !isBoston ? <NycHubLinkGrid excludePath={landingPath} /> : null}
        {isBoston ? (
          <BostonHubLinkGrid excludePath={landingPath} includeNeighborhoods={isShoppableHub} />
        ) : null}

        {/* Products Section */}
        <div id="in-stock" className="mb-12 scroll-mt-24">
          {isLoading ? (
            <>
              <h2 className="text-3xl font-bold mb-2 text-gray-900">
                {isShoppableHub ? 'In stock now — add to cart' : 'Recommended Products'}
              </h2>
              {isShoppableHub ? (
                <p className="text-slate-600 mb-6">Live catalog with price and add to cart. Same products Googlebot sees on this URL.</p>
              ) : null}
              <LoadingSpinner size="lg" />
            </>
          ) : products && products.data && products.data.length > 0 ? (
            <>
              <h2 className="text-3xl font-bold mb-2 text-gray-900">
                {isShoppableHub ? 'In stock now — add to cart' : 'Recommended Products'}
              </h2>
              {isShoppableHub ? (
                <p className="text-slate-600 mb-6">Live catalog with price and add to cart. Same products Googlebot sees on this URL.</p>
              ) : null}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 mb-8">
                {products.data.map((product) => (
                  <ProductCard key={product._id} product={product} />
                ))}
              </div>
              {products.pagination && products.pagination.pages > 1 && (
                <div className="flex justify-center gap-2 mt-8">
                  {Array.from({ length: products.pagination.pages }, (_, i) => i + 1).map((pageNum) => (
                    <Link
                      key={pageNum}
                      to={`?page=${pageNum}`}
                      className={`px-4 py-2 rounded ${
                        page === pageNum
                          ? 'bg-primary-600 text-white'
                          : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                      }`}
                    >
                      {pageNum}
                    </Link>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="text-center py-12">
              <p className="text-gray-600 mb-4">Browse the full catalog for this topic.</p>
              <Link
                to="/products"
                className="inline-block bg-primary-600 text-white px-6 py-3 rounded-lg hover:bg-primary-700 transition-colors"
              >
                Browse All Products
              </Link>
            </div>
          )}
        </div>

        {isShoppableHub ? <HubBuyerRatings products={products?.data || []} /> : null}

        {isShoppableHub ? (
          <section className="mb-12 rounded-2xl border border-slate-200 bg-slate-50 p-6 md:p-8" aria-labelledby="hub-nationwide-heading">
            <h2 id="hub-nationwide-heading" className="text-2xl md:text-3xl font-bold text-[#1E3A8A] mb-3">
              {isBoston ? BOSTON_HUB_SHIP_HEADING : NYC_HUB_NATIONWIDE_HEADING}
            </h2>
            <p className="text-slate-700 leading-relaxed">
              {isBoston ? BOSTON_HUB_SHIP_BODY : NYC_HUB_NATIONWIDE_BODY}
            </p>
          </section>
        ) : null}

        {problemPoints.length > 0 && (
          <div className="bg-red-50 border-l-4 border-red-500 p-6 mb-8 rounded-r-lg">
            <div className="flex items-start">
              <AlertCircle className="text-red-500 mr-3 mt-1 flex-shrink-0" size={24} />
              <div>
                <h2 className="text-xl font-semibold text-red-900 mb-3">
                  Common Problems Pet Owners Face
                </h2>
                <ul className="space-y-2 text-red-800">
                  {problemPoints.map((point, index) => (
                    <li key={index} className="flex items-start">
                      <span className="mr-2">•</span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {solutionPoints.length > 0 && (
          <div className="bg-green-50 border-l-4 border-green-500 p-6 mb-8 rounded-r-lg">
            <div className="flex items-start">
              <CheckCircle className="text-green-500 mr-3 mt-1 flex-shrink-0" size={24} />
              <div>
                <h2 className="text-xl font-semibold text-green-900 mb-3">
                  How We Can Help
                </h2>
                <ul className="space-y-2 text-green-800">
                  {solutionPoints.map((point, index) => (
                    <li key={index} className="flex items-start">
                      <span className="mr-2">•</span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* FAQ Section */}
        {faqItems.length > 0 && (
          <div className="mb-12">
            <h2 className="text-3xl font-bold mb-6 text-gray-900">
              Frequently Asked Questions
            </h2>
            <div className="space-y-6">
              {faqItems.map((faq, index) => (
                <div key={index} className="bg-white border border-gray-200 rounded-lg p-6 shadow-sm">
                  <h3 className="text-xl font-semibold mb-2 text-gray-900">
                    {decodeHtmlEntities(faq.question)}
                  </h3>
                  <p className="text-gray-700 leading-relaxed">{decodeHtmlEntities(faq.answer)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CTA Section */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-8 text-center">
          <h2 className="text-2xl font-bold mb-4 text-[#1E3A8A]">
            {isBoston
              ? ORDERING_PAUSED
                ? 'Boston shipping when checkout opens'
                : 'Ready to ship to Boston?'
              : ORDERING_PAUSED
                ? 'Same-day NYC when checkout opens'
                : 'Need it tonight?'}
          </h2>
          <p className="text-gray-700 mb-6">
            {isBoston
              ? ORDERING_PAUSED
                ? 'Browse the catalog now. When checkout opens, Boston orders ship in 2–5 business days. Free over $49. Call if you have a question.'
                : `${BOSTON_SHIP_PROMISE} Call ${TONIGHT.phone} if you have a question.`
              : ORDERING_PAUSED
                ? 'Browse the catalog now. When checkout opens: order by 3 PM weekdays (1 PM weekends). Call if you have a question.'
                : `${TONIGHT.shortPromise}. Call ${TONIGHT.phone} if you have a question.`}
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link
              to="/products"
              className="inline-block bg-[#1E3A8A] text-white px-8 py-3 rounded-lg hover:bg-[#1e40af] transition-colors font-semibold"
            >
              {isBoston
                ? ORDERING_PAUSED
                  ? 'Browse products'
                  : 'Shop Boston shipping'
                : ORDERING_PAUSED
                  ? 'Browse products'
                  : 'Shop tonight'}
            </Link>
            <Link
              to="/faq"
              className="inline-block bg-white text-primary-600 border-2 border-primary-600 px-8 py-3 rounded-lg hover:bg-primary-50 transition-colors font-semibold"
            >
              View FAQ
            </Link>
          </div>
        </div>
      </div>
    </>
  );
};

export default SEOLandingPage;

