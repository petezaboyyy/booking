(function (global) {
  'use strict';

  const staffRoutes = new Set(['/approvals', '/room-management', '/booking-settings']);

  function hasStaffMenu(items) {
    return Array.isArray(items) && items.some(item => {
      const path = String(item?.url || '').split('?')[0];
      return staffRoutes.has(path) || hasStaffMenu(item?.children);
    });
  }

  function usesAdminUi(user) {
    const status = Number(user?.status);
    const permissions = Array.isArray(user?.permission) ? user.permission : [];
    return status === 1
      || status === 2
      || permissions.includes('can_manage_booking')
      || permissions.includes('can_config')
      || (user?.can_approve_bookings ?? hasStaffMenu(user?.menus));
  }

  async function refreshUser(authManager) {
    if (authManager?.isAuthenticated?.() && typeof authManager.checkAuthStatus === 'function') {
      const session = await authManager.checkAuthStatus();
      return session.user;
    }
    return authManager?.getUser?.() ?? authManager?.state?.user;
  }

  global.BookingUiRole = {usesAdminUi, refreshUser};
})(typeof window === 'undefined' ? globalThis : window);
