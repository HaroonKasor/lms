import { defineConfig } from 'prisma/config';

const databaseUrl = String(process.env.DATABASE_URL || '').trim();
const args = process.argv.slice(2);
const command = args[0];
const canRunWithoutDatabaseUrl = command === 'generate'
    || command === 'validate'
    || (command === 'migrate' && args[1] === 'diff' && (
        args.includes('--from-empty')
        || (
            args.includes('--from-schema-datamodel')
            && args.includes('--to-schema-datamodel')
        )
        || (args.includes('--from-schema') && args.includes('--to-schema'))
    ));

if (!databaseUrl && !canRunWithoutDatabaseUrl) {
    throw new Error(
        'DATABASE_URL is required for Prisma commands that can access a database. '
        + 'Only generate, validate, and migrate diff --from-empty may run without it.'
    );
}

export default defineConfig({
    schema: 'prisma/schema.prisma',
    datasource: {
        // This inert value is used only by commands explicitly allowed above,
        // none of which connect to a database.
        url: databaseUrl || 'mysql://unused:unused@invalid.invalid:3306/unused',
    },
});
