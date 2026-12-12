import fs from 'fs';
import path from 'path';
import { ORDERING_PAUSED, ORDERING_PAUSED_MESSAGE } from '../../../config/ordering';

describe('ordering hold', () => {
  test('customer-facing pause copy stays in place', () => {
    expect(ORDERING_PAUSED_MESSAGE).toMatch(/start accepting orders soon/i);
  });

  test('production default keeps checkout paused; tests open the path', () => {
    // Jest runs with NODE_ENV=test so create-order suites can exercise the API.
    expect(process.env.NODE_ENV).toBe('test');
    expect(ORDERING_PAUSED).toBe(false);

    const src = fs.readFileSync(
      path.resolve(__dirname, '../../../config/ordering.ts'),
      'utf8'
    );
    expect(src).toMatch(/NODE_ENV === 'test'/);
    expect(src).toMatch(/\? false/);
    expect(src).toMatch(/: true/);
  });
});
