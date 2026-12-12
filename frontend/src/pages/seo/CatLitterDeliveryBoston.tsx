import SEOLandingPage from '../SEOLandingPage';

/**
 * Targets: "cat litter delivery Boston", "cat litter Cambridge", "litter delivery Somerville"
 * Honest ship-to-Boston — no same-day Boston claims.
 */
const CatLitterDeliveryBoston = () => (
  <SEOLandingPage
    market="boston"
    keyword="cat-litter-delivery-boston"
    title="Cat Litter Delivery Boston — Free Shipping Over $49 | Petshiwu"
    description="Cat litter shipped to Boston in 2–5 business days. Clumping, crystal, pine, and natural litters. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only."
    h1="Cat Litter Delivery to Boston & Greater Boston"
    introContent="Heavy litter jugs and Boston walk-ups are a bad mix. Petshiwu ships clumping clay, crystal, pine, and natural litters to Boston, Cambridge, Somerville, and nearby cities in 2–5 business days. Free shipping on orders $49+. No Autoship required. Same-day remains NYC-only."
    shoppableHub
    problemPoints={[
      'Hauling multi-pack litter up stairs and onto the T',
      'Running out of a specific clumping formula mid-week',
      'Local free-delivery thresholds that start too high',
      'Paying app fees for grocery-aisle litter only',
    ]}
    solutionPoints={[
      'Clumping, crystal, pine, and natural litter options',
      'Ship litter with food in one cart',
      'Free shipping on orders $49+',
      'No Autoship required',
      'Honest 2–5 business day window to Greater Boston',
    ]}
    faqItems={[
      {
        question: 'Do you ship cat litter to Boston?',
        answer:
          'Yes. Cat litter ships with the rest of your order in 2–5 business days. Free shipping on orders $49+.',
      },
      {
        question: 'Can I get litter delivered to Cambridge or Somerville?',
        answer:
          'Yes. Cambridge, Somerville, Brookline, and the rest of Greater Boston ship on the same 2–5 business day window.',
      },
    ]}
    searchTerms={[
      'cat litter delivery Boston',
      'cat litter Cambridge',
      'litter delivery Somerville',
    ]}
    petType="cat"
  />
);

export default CatLitterDeliveryBoston;
