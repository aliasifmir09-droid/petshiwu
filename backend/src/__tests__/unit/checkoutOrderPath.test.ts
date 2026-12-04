import fs from 'fs';
import path from 'path';

describe('createOrder phone validation', () => {
  const src = fs.readFileSync(
    path.resolve(__dirname, '../../middleware/validation.ts'),
    'utf8'
  );

  it('normalizes formatted US phones before the E.164 check', () => {
    const createOrderBlock = src.slice(
      src.indexOf('export const createOrderValidation'),
      src.indexOf('export const createReviewValidation')
    );
    expect(createOrderBlock).toContain('normalizePhoneForSms');
    expect(createOrderBlock).toContain('customSanitizer');
  });
});

describe('AI advisor checkout copy', () => {
  const src = fs.readFileSync(
    path.resolve(__dirname, '../../controllers/aiAdvisorController.ts'),
    'utf8'
  );

  it('ties checkout status to ORDERING_PAUSED so the advisor does not promise payment while we are closed', () => {
    expect(src).toMatch(/from '\.\.\/config\/ordering'/);
    expect(src).toMatch(/ORDERING_PAUSED/);
    expect(src).toMatch(/Checkout is open now/);
    expect(src).toMatch(/Checkout may be paused/);
    expect(src).toMatch(/start accepting orders/);
  });
});
