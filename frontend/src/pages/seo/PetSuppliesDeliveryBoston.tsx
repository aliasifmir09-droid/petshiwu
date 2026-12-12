import SEOLandingPage from '../SEOLandingPage';

/**
 * Targets: "pet supplies delivery Boston", "online pet store Boston", "pet food delivery Boston"
 * Honest ship-to-Boston — no same-day Boston claims.
 */
const PetSuppliesDeliveryBoston = () => (
  <SEOLandingPage
    market="boston"
    keyword="pet-supplies-delivery-boston"
    title="Pet Supplies Delivery Boston — Free Shipping Over $49 | Petshiwu"
    description="Pet supplies shipped to Boston in 2–5 business days. 10,000+ products for dogs, cats, birds, fish, and more. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only."
    h1="Pet Supplies Delivery to Boston & Greater Boston"
    introContent="Greater Boston needs a full pet catalog without a $100 local free-delivery gate or an Autoship trap. Petshiwu ships 10,000+ products to Boston, Cambridge, Somerville, Brookline, Quincy, Newton, and nearby ZIPs in 2–5 business days. Free shipping on orders $49+. Same-day delivery is NYC-only on locally stocked items — we stay honest about Boston speed."
    shoppableHub
    problemPoints={[
      'Local free delivery that starts at $100+',
      'Boutique shops with hundreds of SKUs, not thousands',
      'App delivery fees on thin grocery-aisle pet selections',
      'National brands with almost no Boston-local SEO pages',
      'Subscription lock-in for everyday pricing',
    ]}
    solutionPoints={[
      '10,000+ products for dogs, cats, birds, fish, reptiles, and small pets',
      'Free shipping on orders $49+ ($7 under)',
      'Full self-serve checkout — no phone order required',
      'No Autoship required',
      'Neighborhood pages across Cambridge, Somerville, Brookline, East Boston, Roxbury, Charlestown, Medford, Malden, Watertown, and more',
    ]}
    faqItems={[
      {
        question: 'Do you deliver pet supplies to all of Greater Boston?',
        answer:
          'We ship to Boston and surrounding cities including Cambridge, Somerville, Brookline, Quincy, and Newton in 2–5 business days. Free shipping on orders $49+.',
      },
      {
        question: 'How does Petshiwu compare to local Boston pet shops?',
        answer:
          'Local shops win walk-in advice and true same-day radius. We win catalog depth (10,000+ SKUs), free shipping at $49, and self-serve checkout without a $100 free-delivery gate.',
      },
      {
        question: 'Do you offer same-day pet delivery in Boston?',
        answer:
          'Not yet. Same-day is New York City only on locally stocked items. Boston orders ship in 2–5 business days.',
      },
    ]}
    searchTerms={[
      'pet supplies delivery Boston',
      'pet food delivery Boston',
      'online pet store Boston',
      'pet supplies Cambridge',
    ]}
  />
);

export default PetSuppliesDeliveryBoston;
