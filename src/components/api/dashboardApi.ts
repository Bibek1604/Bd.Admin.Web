import { useAuthStore } from '../../store/authStore';
import { handleResponse } from './apiHelpers';
import { BASE_URL, getHeaders } from '../baseUrl';
import { ADMIN_ROUTES } from '../../api/adminRoutes';

const getAuthToken = () => useAuthStore.getState().token || undefined;

export const dashboardApi = {
  getStats: async () => {
    const response = await fetch(`${BASE_URL}${ADMIN_ROUTES.dashboardOverview.replace(/^\//, '')}`, {
      method: 'GET',
      headers: getHeaders(getAuthToken()),
    });
    return handleResponse(response);
  },
};
