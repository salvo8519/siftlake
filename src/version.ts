import versionMeta from '../version.json';

export const APP_VERSION: string = versionMeta.version;
export const APP_VERSION_LABEL = `v${APP_VERSION}`;
export const API_VERSION: string = versionMeta.apiVersion;
export const RELEASE_CHANNEL: string = versionMeta.releaseChannel;
