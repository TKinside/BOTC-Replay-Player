import type { Match } from '../core/sharedEngine';
import type { MobileLongImageOptions } from './mobileLongImageLayout';
import {
  renderMobileLongImage,
  saveLongImageToLibrary,
  shareLongImage,
} from './mobileLongImageRenderer.web';

export interface RenderedLongImage {
  uri: string;
  dataUrl?: string;
  width: number;
  height: number;
  byteSize: number;
}

export interface SaveLongImageResult {
  saved: boolean;
  method: 'download' | 'media-library' | 'permission-denied' | 'unsupported';
  message: string;
}

export interface ShareLongImageResult {
  shared: boolean;
  method:
    | 'web-share'
    | 'native-share'
    | 'download-fallback'
    | 'cancelled'
    | 'unavailable';
  message: string;
}

export type RenderLongImageFn = (
  match: Match,
  options: MobileLongImageOptions,
) => Promise<RenderedLongImage>;

export type SaveLongImageToLibraryFn = (
  img: RenderedLongImage,
  filename?: string,
) => Promise<SaveLongImageResult>;

export type ShareLongImageFn = (
  img: RenderedLongImage,
  title?: string,
) => Promise<ShareLongImageResult>;

/**
 * Platform-isolated long-image rendering & export entry.
 *
 * Metro resolution:
 * - Web builds automatically resolve `mobileLongImageRenderer.web.ts` (HTML5 Canvas 2D; zero Skia WASM).
 * - iOS / Android builds automatically resolve `mobileLongImageRenderer.native.ts` (Skia + Expo FileSystem / MediaLibrary / Sharing).
 * - TypeScript / Node resolves this file and re-exports the Web fallback implementation and shared contracts.
 */
export {
  renderMobileLongImage,
  saveLongImageToLibrary,
  shareLongImage,
};
