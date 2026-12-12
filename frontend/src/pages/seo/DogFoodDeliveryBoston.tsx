import SEOLandingPage from '../SEOLandingPage';

/**
 * Targets: "dog food delivery Boston", "dog food delivery Cambridge", "buy dog food online Boston"
 * Honest ship-to-Boston — no same-day Boston claims.
 */
const DogFoodDeliveryBoston = () => (
  <SEOLandingPage
    market="boston"
    keyword="dog-food-delivery-boston"
    title="Dog Food Delivery Boston — Free Shipping Over $49 | Petshiwu"
    description="Dog food shipped to Boston in 2–5 business days. Dry, wet, puppy, senior, and vet diets. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only."
    h1="Dog Food Delivery to Boston & Greater Boston"
    introContent="Skip hauling 30-pound bags through Boston walk-ups and the T. Petshiwu ships dog food to Boston, Cambridge, Somerville, Brookline, and nearby suburbs in 2–5 business days — Purina, Blue Buffalo, Royal Canin, Hill's, and more. Free shipping on orders $49+. No Autoship required. Same-day delivery is NYC-only on locally stocked items; Boston gets honest nationwide shipping."
    shoppableHub
    problemPoints={[
      'Carrying heavy dog food bags through walk-ups and subway stations',
      'Local free delivery that only kicks in at $100+',
      'Running out mid-week with only aisle-thin grocery options',
      'Subscription lock-in just to get a competitive online price',
      'Hard-to-find vet diets at nearby shops',
    ]}
    solutionPoints={[
      '1,000+ dog food SKUs shipped to Greater Boston',
      'Dry, wet, grain-free, puppy, senior, and therapeutic diets',
      'Free shipping on orders $49+ ($7 under)',
      'No Autoship required — buy once and reorder when you want',
      'Clear 2–5 business day window — no fake same-day Boston claims',
    ]}
    faqItems={[
      {
        question: 'What dog food brands do you ship to Boston?',
        answer:
          'We stock Purina Pro Plan, Blue Buffalo, Royal Canin, Hill\'s Science Diet, Wellness, Acana, Merrick, and many more — over 1,000 dog food products available to ship to Boston.',
      },
      {
        question: 'Do you have grain-free dog food for Boston delivery?',
        answer:
          'Yes. Filter for grain-free on the catalog. Brands include Acana, Blue Buffalo Wilderness, Merrick Grain Free, and Wellness CORE.',
      },
      {
        question: 'Is dog food delivery free to Boston?',
        answer:
          'Orders $49 and over ship free to Boston and the contiguous US (except Alaska and Hawaii). Under $49, delivery is $7.',
      },
    ]}
    searchTerms={[
      'dog food delivery Boston',
      'dog food Cambridge',
      'buy dog food online Boston',
      'grain free dog food Boston',
    ]}
    petType="dog"
    category="dog-food"
  />
);

export default DogFoodDeliveryBoston;
