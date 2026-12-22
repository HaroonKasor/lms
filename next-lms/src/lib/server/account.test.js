/** @jest-environment node */

import { mustChangePasswordOnGoogleLogin } from './account';

test('Google-only accounts never receive an mcp claim', () => {
    expect(mustChangePasswordOnGoogleLogin({ mustChangePassword: true, passwordSetAt: null })).toBe(false);
    expect(mustChangePasswordOnGoogleLogin({ mustChangePassword: false, passwordSetAt: new Date() })).toBe(false);
    expect(mustChangePasswordOnGoogleLogin({ mustChangePassword: true, passwordSetAt: new Date() })).toBe(true);
});
