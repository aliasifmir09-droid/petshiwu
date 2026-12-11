import { Link } from 'react-router-dom';
import { BOSTON_HUB_LINKS, BOSTON_NEIGHBORHOOD_PAGES } from '@/data/bostonShopHub';

interface BostonHubLinkGridProps {
  excludePath?: string;
  /** Include the ten neighborhood landings for internal linking. */
  includeNeighborhoods?: boolean;
}

const BostonHubLinkGrid = ({ excludePath, includeNeighborhoods = false }: BostonHubLinkGridProps) => {
  const neighborhoodLinks = includeNeighborhoods
    ? BOSTON_NEIGHBORHOOD_PAGES.map((page) => ({
        path: `/${page.keyword}`,
        title: `Pet supplies ${page.areaName}`,
        text: `Ships to ${page.nearby} in 2–5 business days.`,
      }))
    : [];

  const seen = new Set<string>();
  const links = [...BOSTON_HUB_LINKS, ...neighborhoodLinks].filter((item) => {
    if (item.path === excludePath || seen.has(item.path)) return false;
    seen.add(item.path);
    return true;
  });

  return (
    <section className="bg-white py-12" aria-labelledby="boston-hub-links-heading">
      <div className={excludePath ? '' : 'container mx-auto px-4 lg:px-8'}>
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-brand-orange">
          Greater Boston
        </p>
        <h2 id="boston-hub-links-heading" className="text-2xl md:text-3xl font-bold text-[#1E3A8A] mb-2">
          Ships to Boston in 2–5 business days
        </h2>
        <p className="text-slate-600 mb-6 max-w-2xl">
          Free shipping on orders $49+. Same-day delivery is NYC-only on locally stocked items — not Boston yet.
        </p>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {links.map((item) => (
            <li key={item.path}>
              <Link
                to={item.path}
                className="block h-full rounded-2xl border border-slate-200 bg-white p-5 hover:border-[#1E3A8A]/40 hover:shadow-sm"
              >
                <h3 className="font-semibold text-[#1E3A8A] mb-2">{item.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{item.text}</p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

export default BostonHubLinkGrid;
