import SEOLandingPage from '../SEOLandingPage';

/**
 * Targets: "cat food delivery Boston", "cat litter delivery Cambridge"
 * Honest ship-to-Boston — no same-day Boston claims.
 */
const CatFoodDeliveryBoston = () => (
  <SEOLandingPage
    market="boston"
    keyword="cat-food-delivery-boston"
    title="Cat Food Delivery Boston — Free Shipping Over $49 | Petshiwu"
    description="Cat food and litter shipped to Boston in 2–5 business days. Wet, dry, and specialty diets. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only."
    h1="Cat Food Delivery to Boston & Greater Boston"
    introContent="Apartment litter runs and heavy wet-food cases are a pain in Boston walk-ups. Petshiwu ships cat food and litter to Boston, Cambridge, Somerville, and nearby neighborhoods in 2–5 business days. Free shipping on orders $49+. No Autoship required. Same-day remains NYC-only."
    shoppableHub
    problemPoints={[
      'Hauling litter and wet-food cases up Boston stairs',
      'Running out of a specific pâté or prescription diet',
      'Local free-delivery thresholds that start too high',
      'Autoship pressure from national sites',
    ]}
    solutionPoints={[
      'Wet, dry, kitten, senior, and specialty cat foods',
      'Litter and litter accessories in the same order',
      'Free shipping on orders $49+',
      'No Autoship required',
      'Honest 2–5 business day shipping to Greater Boston',
    ]}
    faqItems={[
      {
        question: 'Do you ship cat litter to Boston?',
        answer:
          'Yes. Cat litter ships with the rest of your order in 2–5 business days. Free shipping on orders $49+.',
      },
      {
        question: 'Can I get prescription cat food delivered to Boston?',
        answer:
          'We carry major therapeutic brands. Follow the product page for any vet-authorization steps. Once ready, Boston shipping is 2–5 business days.',
      },
    ]}
    searchTerms={[
      'cat food delivery Boston',
      'cat litter delivery Cambridge',
      'wet cat food Boston',
    ]}
    petType="cat"
    category="cat-food"
  />
);

export default CatFoodDeliveryBoston;
