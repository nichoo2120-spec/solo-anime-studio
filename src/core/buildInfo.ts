import packageInfo from '../../package.json';
declare const __STUDIO_SOURCE_DIGEST__:string;
export const buildInfo={version:packageInfo.version,correction:Number(packageInfo.version.split('.').at(-1)),renderer:50,sourceDigest:typeof __STUDIO_SOURCE_DIGEST__==='string'?__STUDIO_SOURCE_DIGEST__:'test',mode:import.meta.env.DEV?'development':'production'};
