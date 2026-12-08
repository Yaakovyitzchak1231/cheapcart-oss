// Vercel entry: GET /api/search (same handler the Netlify function used).
import handler from "../netlify/functions/search.mjs";
export const GET = (req) => handler(req);
