const nextJest = require('next/jest');

const createJestConfig = nextJest({
    dir: './',
});

const customJestConfig = {
    setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
    testEnvironment: 'jest-environment-jsdom',
    testPathIgnorePatterns: ['<rootDir>/e2e/'],
    moduleNameMapper: {
        '^@/(.*)$': '<rootDir>/src/$1',
    },
};

// next/jest adds its own node_modules exclusions before custom patterns.
// Allow the ESM dependencies of sanitize-html 2.19 to use Next's SWC transformer.
const esmPackages = [
    'lucide-react',
    'htmlparser2',
    'domelementtype',
    'domhandler',
    'domutils',
    'dom-serializer',
    'entities',
].join('|');

module.exports = async () => {
    const config = await createJestConfig(customJestConfig)();
    return {
        ...config,
        transformIgnorePatterns: config.transformIgnorePatterns.map((pattern) =>
            pattern.replace('/node_modules/', `/node_modules/(?!(?:${esmPackages})/)`),
        ),
    };
};
