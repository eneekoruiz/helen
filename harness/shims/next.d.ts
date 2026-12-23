import type { ReactNode } from 'react';
export type Metadata = { [key: string]: unknown; title?: string | { default: string; template?: string }; description?: string };
export type Viewport = { [key: string]: unknown };
export declare namespace MetadataRoute { interface Manifest { [key: string]: unknown } }
export type LayoutProps = { children: ReactNode };
