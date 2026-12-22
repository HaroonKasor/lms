import dotenv from 'dotenv';
import mariadb from 'mariadb';

dotenv.config({ path: '.env.local', quiet: true });
const dryRun = process.argv.includes('--dry-run');
const databaseUrl = String(process.env.DATABASE_URL || '').trim();
if (!databaseUrl) throw new Error('DATABASE_URL is required.');
const url = new URL(databaseUrl);
const pool = mariadb.createPool({ host: url.hostname, port: Number(url.port || 3306), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), database: decodeURIComponent(url.pathname.slice(1)), connectionLimit: 1 });
const parse = (value) => { try { return typeof value === 'string' ? JSON.parse(value) : value || {}; } catch { return {}; } };
const code = (value, fallback = '') => String(value || fallback || '').trim().toUpperCase().replace(/\s+/g, '_').slice(0, 50);

let connection;
try {
    connection = await pool.getConnection();
    const groupRows = await connection.query("SELECT organization_id, storage_path, title, metadata_json FROM learning_assets WHERE asset_type = 'document' AND storage_path LIKE '__map__/admin-group/%'");
    const membershipRows = await connection.query("SELECT organization_id, storage_path, metadata_json FROM learning_assets WHERE asset_type = 'document' AND storage_path LIKE '__map__/user-groups/%' ORDER BY id DESC");
    const groups = groupRows.map((row) => { const meta = parse(row.metadata_json); return { organizationId: Number(row.organization_id), id: Number(meta.id || String(row.storage_path).replace('__map__/admin-group/', '')), code: code(meta.code, meta.name || row.title), name: String(meta.name || row.title || '').trim(), description: String(meta.description || ''), roleCode: String(meta.roleCode || 'LEARNER').trim().toUpperCase(), roles: Array.isArray(meta.roles) ? meta.roles : [], isSystemDefault: Boolean(meta.isSystemDefault), isActive: meta.isActive !== false }; }).filter((group) => group.id && group.code && group.name);
    const memberships = new Map();
    for (const row of membershipRows) { const meta = parse(row.metadata_json); const userId = Number(meta.userId || String(row.storage_path).replace('__map__/user-groups/', '')); const key = `${row.organization_id}:${userId}`; if (!memberships.has(key)) memberships.set(key, { organizationId: Number(row.organization_id), userId, codes: Array.isArray(meta.groups) ? meta.groups.map((item) => String(item).trim().toUpperCase()).filter(Boolean) : [] }); }
    const report = { dryRun, discovered: { groups: groups.length, membershipMaps: memberships.size }, groups: { created: 0, updated: 0, mapped: 0 }, memberships: { created: 0, existing: 0, skippedNoOrgUser: 0 } };
    if (!dryRun) await connection.beginTransaction();
    const departments = new Map();
    for (const group of groups) {
        const mapped = await connection.query('SELECT department_id FROM department_group_metadata WHERE legacy_group_id = ? LIMIT 1', [group.id]);
        let departmentId = mapped[0]?.department_id;
        if (!departmentId) {
            const same = await connection.query('SELECT id, organization_id, code FROM departments WHERE id = ? LIMIT 1', [group.id]);
            if (!same[0]) { if (!dryRun) await connection.query('INSERT INTO departments (id, organization_id, code, name, status) VALUES (?, ?, ?, ?, ?)', [group.id, group.organizationId, group.code, group.name, group.isActive ? 'active' : 'inactive']); departmentId = group.id; report.groups.created += 1; }
            else if (Number(same[0].organization_id) === group.organizationId && same[0].code === group.code) { departmentId = same[0].id; report.groups.updated += 1; if (!dryRun) await connection.query('UPDATE departments SET name = ?, status = ? WHERE id = ?', [group.name, group.isActive ? 'active' : 'inactive', departmentId]); }
            else { if (!dryRun) { const result = await connection.query('INSERT INTO departments (organization_id, code, name, status) VALUES (?, ?, ?, ?)', [group.organizationId, `${group.code}_${group.id}`.slice(0, 50), group.name, group.isActive ? 'active' : 'inactive']); departmentId = result.insertId; } else departmentId = -group.id; report.groups.created += 1; }
            if (!dryRun) await connection.query('INSERT INTO department_group_metadata (department_id, organization_id, legacy_group_id, description, role_code, roles, is_system_default, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NOW())', [departmentId, group.organizationId, group.id, group.description, group.roleCode, JSON.stringify(group.roles), group.isSystemDefault]);
            report.groups.mapped += 1;
        } else { report.groups.updated += 1; if (!dryRun) { await connection.query('UPDATE departments SET code = ?, name = ?, status = ? WHERE id = ?', [group.code, group.name, group.isActive ? 'active' : 'inactive', departmentId]); await connection.query('UPDATE department_group_metadata SET organization_id = ?, description = ?, role_code = ?, roles = ?, is_system_default = ?, updated_at = NOW() WHERE legacy_group_id = ?', [group.organizationId, group.description, group.roleCode, JSON.stringify(group.roles), group.isSystemDefault, group.id]); } }
        departments.set(`${group.organizationId}:${group.code}`, departmentId);
    }
    for (const membership of memberships.values()) {
        const orgUser = await connection.query('SELECT 1 FROM organization_users WHERE organization_id = ? AND user_id = ? LIMIT 1', [membership.organizationId, membership.userId]);
        if (!orgUser[0]) { report.memberships.skippedNoOrgUser += membership.codes.length; continue; }
        for (const groupCode of membership.codes) { let departmentId = departments.get(`${membership.organizationId}:${groupCode}`); if (!departmentId) { const row = await connection.query('SELECT dgm.department_id FROM department_group_metadata dgm JOIN departments d ON d.id = dgm.department_id WHERE dgm.organization_id = ? AND d.code = ? LIMIT 1', [membership.organizationId, groupCode]); departmentId = row[0]?.department_id; } if (!departmentId) continue; const existing = await connection.query('SELECT 1 FROM department_users WHERE department_id = ? AND user_id = ? LIMIT 1', [departmentId, membership.userId]); if (existing[0]) { report.memberships.existing += 1; continue; } report.memberships.created += 1; if (!dryRun) await connection.query('INSERT INTO department_users (department_id, user_id, organization_id) VALUES (?, ?, ?)', [departmentId, membership.userId, membership.organizationId]); }
    }
    if (!dryRun) await connection.commit();
    console.log(JSON.stringify(report));
} catch (error) { if (connection) await connection.rollback(); throw error; } finally { connection?.release(); await pool.end(); }
