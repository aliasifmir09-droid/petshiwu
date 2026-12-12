import SEOLandingPage from '../SEOLandingPage';

/**
 * Targets: "prescription pet food Boston", "vet diet delivery Boston", "Hill's Boston"
 * Honest ship-to-Boston — no same-day Boston claims.
 */
const PrescriptionPetFoodBoston = () => (
  <SEOLandingPage
    market="boston"
    keyword="prescription-pet-food-boston"
    title="Prescription Pet Food Boston — Vet Diets Ship Free Over $49 | Petshiwu"
    description="Prescription and therapeutic pet food shipped to Boston in 2–5 business days. Hill's, Royal Canin, Purina Pro Plan Veterinary, and more. Free shipping on orders $49+. Same-day is NYC-only."
    h1="Prescription Pet Food Delivered to Boston"
    introContent="When your Boston vet recommends a therapeutic diet, you need depth — not a hope-and-aisle search. Petshiwu ships major prescription and specialty diets to Greater Boston in 2–5 business days. Free shipping on orders $49+. Follow each product page for any vet-authorization steps. Same-day is NYC-only."
    shoppableHub
    problemPoints={[
      'Local shops out of the exact therapeutic formula',
      'Driving across town for a single bag of vet diet',
      'Autoship pressure on national sites for medical diets',
      'Unclear shipping windows for Boston ZIPs',
    ]}
    solutionPoints={[
      'Major therapeutic brands for dogs and cats',
      'Free shipping on orders $49+',
      'No Autoship required',
      'Honest 2–5 business day shipping once the order is ready',
    ]}
    faqItems={[
      {
        question: 'Can I get prescription dog food shipped to Boston?',
        answer:
          'We carry major therapeutic brands. Follow the product page for any vet-authorization steps. Once ready, Boston shipping is 2–5 business days with free shipping on orders $49+.',
      },
      {
        question: 'Do you carry Hill’s and Royal Canin veterinary diets for Boston?',
        answer:
          'Yes. Browse therapeutic and specialty diets in the catalog. Availability depends on stock; checkout shows the live ship window.',
      },
    ]}
    searchTerms={[
      'prescription pet food Boston',
      'vet diet delivery Boston',
      'Hills Science Diet Boston',
      'Royal Canin veterinary Boston',
    ]}
    petType="dog"
    category="dog-food"
  />
);

export default PrescriptionPetFoodBoston;
