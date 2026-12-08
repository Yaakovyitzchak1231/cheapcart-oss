// Vercel entry: POST /api/judge (same handler the Netlify function used).
import handler from "../netlify/functions/judge.mjs";
export const POST = (req) => handler(req, {});
export const GET = (req) => handler(req, {});
