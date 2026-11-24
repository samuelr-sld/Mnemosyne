import type { Plugin } from 'vite';
export const MODEL: string;
export const MODEL_FILES: Record<string, string>;
export const ORT_FILES: Record<string, string>;
export function sha256(buf: Uint8Array): string;
export function expectedFiles(): [string, string][];
export function checkModelFiles(publicDir: string): string[];
export function modelFilesPlugin(): Plugin;
