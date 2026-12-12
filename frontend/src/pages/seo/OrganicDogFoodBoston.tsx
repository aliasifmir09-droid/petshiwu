import SEOLandingPage from '../SEOLandingPage';

/**
 * Targets: "organic dog food Boston", "natural dog food delivery Boston"
 * Honest ship-to-Boston — no same-day Boston claims.
 */
const OrganicDogFoodBoston = () => (
  <SEOLandingPage
    market="boston"
    keyword="organic-dog-food-boston"
    title="Organic Dog Food Boston — Free Shipping Over $49 | Petshiwu"
    description="Organic and natural dog food shipped to Boston in 2–5 business days. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only."
    h1="Organic Dog Food Delivered to Boston"
    introContent="Boston dog owners hunting organic and natural recipes should not settle for a thin grocery aisle. Petshiwu ships organic-leaning and natural dog foods to Greater Boston in 2–5 business days — free shipping on orders $49+, no Autoship required. Same-day remains NYC-only."
    shoppableHub
    problemPoints={[
      'Organic and natural SKUs inconsistently stocked nearby',
      'Hauling heavy bags through walk-ups and the T',
      'Subscription lock-in just to get a competitive online price',
      'Fake same-day Boston claims that do not match real ops',
    ]}
    solutionPoints={[
      'Organic and natural dog food options across major brands',
      'Free shipping on orders $49+ ($7 under)',
      'No Autoship required — buy once and reorder when you want',
      'Clear 2–5 business day window to Boston and nearby cities',
    ]}
    faqItems={[
      {
        question: 'Do you ship organic dog food to Boston?',
        answer:
          'Yes. Organic and natural dog foods ship to Boston in 2–5 business days. Free shipping on orders $49+.',
      },
      {
        question: 'Is organic dog food delivery free to Boston?',
        answer:
          'Orders $49 and over ship free to Boston and the contiguous US (except Alaska and Hawaii). Under $49, delivery is $7.',
      },
    ]}
    searchTerms={[
      'organic dog food Boston',
      'natural dog food delivery Boston',
      'organic dog food Cambridge',
    ]}
    petType="dog"
    category="dog-food"
  />
);

export default OrganicDogFoodBoston;
