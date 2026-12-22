// Pass-through: each page checks the session itself (requireAdminPage) so a
// signed-in staff member without the ADMIN role sees the 403 screen inside the
// admin shell (Figma I2 349:33191) instead of a silent redirect.
// The proxy and /api/groups still enforce ADMIN.
export default function GroupAdminLayout({ children }) {
    return children;
}
