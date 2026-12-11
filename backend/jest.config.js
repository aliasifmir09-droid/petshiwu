module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts', '**/?(*.)+(spec|test).ts'],
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.d.ts',
    '!src/server.ts',
    '!src/**/__tests__/**',
    '!src/**/__mocks__/**'
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1'
  },
  setupFilesAfterEnv: ['<rootDir>/src/__tests__/setup.ts'],
  testTimeout: 30000,
  verbose: true,
  bail: false,
  errorOnDeprecated: false,
  // Show more detailed error messages
  displayName: {
    name: 'PET-SHOP',
    color: 'blue'
  },
  // Run tests serially to avoid database connection conflicts
  maxWorkers: 1,
  // Mongoose/timers can keep the process alive after the suite; CI must exit.
  forceExit: true,
  // Show full error details
  showSeed: false,
  // Better error reporting
  errorOnDeprecated: false,
  // Don't suppress console output
  silent: false,
  // Show all console output
  verbose: true
};

