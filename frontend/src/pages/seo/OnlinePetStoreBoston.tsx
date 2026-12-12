import SEOLandingPage from '../SEOLandingPage';

/**
 * Targets: "online pet store Boston", "best pet supplies Boston", "buy pet food online Boston"
 * Honest ship-to-Boston — no same-day Boston claims.
 */
const OnlinePetStoreBoston = () => (
  <SEOLandingPage
    market="boston"
    keyword="online-pet-store-boston"
    title="Online Pet Store Boston — Free Shipping Over $49 | Petshiwu"
    description="Online pet store for Greater Boston. 10,000+ products shipped in 2–5 business days. Free shipping on orders $49+. No Autoship required. Same-day is NYC-only."
    h1="Online Pet Store for Boston & Greater Boston"
    introContent="Petshiwu is the online pet store built for planned replenishment in Greater Boston — not a fake same-day promise. Ship 10,000+ products to Boston, Cambridge, Somerville, Brookline, East Boston, and nearby cities in 2–5 business days. Free shipping on orders $49+. No Autoship required. Same-day delivery is NYC-only on locally stocked items."
    shoppableHub
    problemPoints={[
      'Local free delivery that starts at $100+',
      'Boutique shops with hundreds of SKUs, not thousands',
      'National brands with almost no Boston-local SEO pages',
      'Subscription lock-in for everyday pricing',
      'Confusing same-day claims that do not match real Boston ops',
    ]}
    solutionPoints={[
      '10,000+ products for dogs, cats, birds, fish, reptiles, and small pets',
      'Free shipping on orders $49+ ($7 under)',
      'Full self-serve checkout — no phone order required',
      'No Autoship required',
      'Neighborhood and intent pages across Greater Boston',
    ]}
    faqItems={[
      {
        question: 'Is Petshiwu an online pet store for Boston?',
        answer:
          'Yes. We ship a full catalog to Greater Boston in 2–5 business days. Free shipping on orders $49+. We are delivery-only — Jackson Heights is warehouse and office, not a walk-in store.',
      },
      {
        question: 'Do you offer same-day pet delivery in Boston?',
        answer:
          'Not yet. Same-day is New York City only on locally stocked items. Boston orders ship in 2–5 business days.',
      },
      {
        question: 'How does Petshiwu compare to Chewy or local Boston shops?',
        answer:
          'Local shops win walk-in advice and true same-day radius. National sites win brand awareness. We win catalog depth, free shipping at $49, and no Autoship requirement — with honest Boston shipping copy.',
      },
    ]}
    searchTerms={[
      'online pet store Boston',
      'best pet supplies Boston',
      'buy pet food online Boston',
      'pet supplies near me Boston',
    ]}
  />
);

export default OnlinePetStoreBoston;
