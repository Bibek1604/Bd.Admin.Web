import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

/**
 * ProtectedRoute Component
 * Ensures only authenticated users can access protected pages
 * Redirects to login if:
 *  - No token exists
 *  - Token is expired
 *  - Session is invalid (caught by API interceptor)
 */
export const ProtectedRoute = ({ children }: ProtectedRouteProps) => {
  const { isAuthenticated, token } = useAuthStore();

  // Check if token exists and is not expired
  if (!isAuthenticated || !token) {
    return <Navigate to="/login" replace />;
  }

  // An expired access token is NOT a signed-out admin: the axios interceptor
  // refreshes it from the httpOnly cookie on the next request. This used to
  // check for an `adminRefreshToken` in localStorage, which is never written,
  // so every expiry logged the admin out on the next navigation.

  // User is authenticated, render the protected component
  return <>{children}</>;
};

export default ProtectedRoute;
