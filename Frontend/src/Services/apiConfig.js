// API base URL. Set VITE_API_BASE_URL in Frontend/.env.local for local
// development (e.g. http://localhost:3000/api). The deployed API remains
// the fallback so existing deployments keep working unchanged.
export const API_BASE_URL = (
    import.meta.env.VITE_API_BASE_URL ||
    "https://react-express-website2.onrender.com/api"
).replace(/\/+$/, "");

export default API_BASE_URL;
