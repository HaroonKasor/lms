import AdminShell from '@/components/shells/AdminShell';
import Forbidden from './Forbidden';

/** The admin shell with only the 403 card (Figma I2), for a page this role may not use. */
export default function ForbiddenPage({ user }) {
    return (
        <AdminShell user={user}>
            <Forbidden />
        </AdminShell>
    );
}
