/**
 * Checkout is paused in production until we start accepting payment again.
 * Integration tests need a live create-order path, so the hold is off when NODE_ENV=test.
 * Override with ORDERING_PAUSED=true|false when you need an explicit value.
 */
const envOverride = process.env.ORDERING_PAUSED;
export const ORDERING_PAUSED =
  envOverride === 'true'
    ? true
    : envOverride === 'false'
      ? false
      : process.env.NODE_ENV === 'test'
        ? false
        : true;

export const ORDERING_PAUSED_MESSAGE =
  'We will start accepting orders soon. Browse the shop and check back shortly — checkout is paused while we finish a few last details.';
