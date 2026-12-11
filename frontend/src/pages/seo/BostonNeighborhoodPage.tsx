import SEOLandingPage from '../SEOLandingPage';
import type { BostonNeighborhoodConfig } from '@/data/bostonShopHub';

type Props = {
  config: BostonNeighborhoodConfig;
};

/**
 * Data-driven Greater Boston neighborhood landing.
 * Always market="boston" so NYC same-day FAQs never inject.
 */
const BostonNeighborhoodPage = ({ config }: Props) => (
  <SEOLandingPage
    market="boston"
    keyword={config.keyword}
    title={config.title}
    description={config.description}
    h1={config.h1}
    introContent={config.introContent}
    problemPoints={config.problemPoints}
    solutionPoints={config.solutionPoints}
    faqItems={config.faqItems}
    searchTerms={config.searchTerms}
  />
);

export default BostonNeighborhoodPage;
