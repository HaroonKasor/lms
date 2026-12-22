import nextVitals from 'eslint-config-next/core-web-vitals';

const config = [
    ...nextVitals.map((entry) => {
        const hasNextPlugin = Boolean(entry?.plugins?.['@next/next']);
        const hasReactPlugin = Boolean(entry?.plugins?.react);
        const hasReactHooksPlugin = Boolean(entry?.plugins?.['react-hooks']);
        if (!hasNextPlugin && !hasReactPlugin && !hasReactHooksPlugin) return entry;
        return {
            ...entry,
            rules: {
                ...entry.rules,
                ...(hasNextPlugin ? { '@next/next/no-img-element': 'off' } : {}),
                ...(hasReactHooksPlugin ? {
                    // Existing React Compiler findings are tracked warnings while
                    // legacy screens are incrementally migrated after the Next 16 upgrade.
                    'react-hooks/set-state-in-effect': 'warn',
                    'react-hooks/preserve-manual-memoization': 'warn',
                    'react-hooks/immutability': 'warn',
                    'react-hooks/refs': 'warn',
                } : {}),
                ...(hasReactPlugin ? { 'react/no-unescaped-entities': 'off' } : {}),
            },
        };
    }),
    {
        ignores: [
            'public/content/**',
            'scripts/**',
            'src/generated/**',
        ],
    },
];

export default config;
