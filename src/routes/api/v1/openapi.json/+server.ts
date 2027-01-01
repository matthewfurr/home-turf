import { openapiDocument } from '#lib/server/api/openapi.ts';
import { unwrapped } from '#lib/server/api/respond.ts';
import type { RequestHandler } from './$types';

/** The one API address anyone may read. The document is the answer itself, not wrapped in `data`. */
export const GET: RequestHandler = () => unwrapped(openapiDocument());
