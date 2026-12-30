import { after } from 'next/server';
import { mcpRoute } from '../../../server/mcp.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

const answers = (req: Request) => mcpRoute(req, (job) => after(job));
export { answers as DELETE, answers as GET, answers as POST };
