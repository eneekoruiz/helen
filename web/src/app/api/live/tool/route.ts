import { after } from 'next/server';
import { liveTool } from '../../../../server/live.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = liveTool((job) => after(job));
