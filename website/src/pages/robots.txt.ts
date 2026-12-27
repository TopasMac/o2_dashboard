import type { APIRoute } from 'astro';
import { live } from '../site';
// Let crawlers read noindex on previews.
export const GET: APIRoute = ({site}) => new Response(
  'User-agent: *\nAllow: /\n' + (live ? 'Sitemap: '+new URL('/sitemap.xml',site).href+'\n' : ''),
  {headers:{'Content-Type':'text/plain'}});
