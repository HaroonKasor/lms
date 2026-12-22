/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
jest.mock('next/navigation', () => ({
    notFound: jest.fn(() => {
        throw new Error('NEXT_NOT_FOUND');
    }),
}));

jest.mock('./UiPreview', () => function UiPreviewStub() {
    return null;
});

const { notFound } = require('next/navigation');
const DevUiPage = require('./page').default;

describe('/dev/ui', () => {
    const original = process.env.NODE_ENV;

    afterEach(() => {
        process.env.NODE_ENV = original;
        notFound.mockClear();
    });

    it('returns 404 in production', () => {
        process.env.NODE_ENV = 'production';
        expect(() => DevUiPage()).toThrow('NEXT_NOT_FOUND');
        expect(notFound).toHaveBeenCalledTimes(1);
    });

    it('renders the gallery outside production', () => {
        process.env.NODE_ENV = 'development';
        expect(DevUiPage()).toBeTruthy();
        expect(notFound).not.toHaveBeenCalled();
    });
});
